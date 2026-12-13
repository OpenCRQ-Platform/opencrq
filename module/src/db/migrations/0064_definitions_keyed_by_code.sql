-- Re-keying changes nothing a reader sees row by row: no doorbell per row, and `updated_at` stays.
ALTER TABLE "finding_definitions" DISABLE TRIGGER "finding_definitions_notify_data_changed";--> statement-breakpoint
ALTER TABLE "asset_evidence" DISABLE TRIGGER "asset_evidence_notify_data_changed";--> statement-breakpoint
ALTER TABLE "measurement_rules" DISABLE TRIGGER "measurement_rules_notify_data_changed";--> statement-breakpoint
-- findingDefinitionIdentifier (finding-definition.ts): the two fold the same ASCII characters, so no locale decides.
CREATE FUNCTION public.finding_definition_identifier(code text, name text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$
  SELECT coalesce(
    nullif(btrim(code, ' ' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13)), ''),
    nullif(btrim(translate(regexp_replace(name, '[\t\n\v\f\r ]+', ' ', 'g'), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), ' '), '')
  )
$function$;--> statement-breakpoint
-- fitDefenceFamily (message-bounds.ts): the same cut on the same UTF-16 length, and the same hash of
-- the UTF-16 code units, so a technique test's code is the one its message carries.
CREATE FUNCTION public.fit_defence_family(family text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE PARALLEL SAFE
AS $function$
DECLARE
  units integer := 0;
  hash bigint := 2166136261;
  point integer;
  kept text := '';
  ch text;
BEGIN
  IF family IS NULL THEN
    RETURN NULL;
  END IF;
  FOR i IN 1 .. char_length(family) LOOP
    point := ascii(substr(family, i, 1));
    IF point > 65535 THEN
      units := units + 2;
      hash := ((hash # (55296 + ((point - 65536) >> 10))::bigint) * 16777619) & 4294967295;
      hash := ((hash # (56320 + ((point - 65536) & 1023))::bigint) * 16777619) & 4294967295;
    ELSE
      units := units + 1;
      hash := ((hash # point::bigint) * 16777619) & 4294967295;
    END IF;
  END LOOP;
  IF units <= 256 THEN
    RETURN family;
  END IF;
  units := 0;
  FOR i IN 1 .. char_length(family) LOOP
    ch := substr(family, i, 1);
    point := CASE WHEN ascii(ch) > 65535 THEN 2 ELSE 1 END;
    EXIT WHEN units + point > 247;
    units := units + point;
    kept := kept || ch;
  END LOOP;
  RETURN kept || '~' || lpad(to_hex(hash), 8, '0');
END
$function$;--> statement-breakpoint
DROP FUNCTION public.finding_definition_of(uuid, uuid, text, text, text, text, text, text, text, text);--> statement-breakpoint
CREATE FUNCTION public.finding_definition_of(
  finding_id uuid,
  cve_row_id uuid,
  cve_published_id text,
  technique_external_id text,
  technique_name text,
  expectation_type text,
  security_platform_type text,
  misconfiguration_check text,
  misconfiguration_kind text,
  misconfiguration_detail text,
  OUT id uuid, OUT kind text, OUT identifier text, OUT code text, OUT name text,
  OUT tests_techniques text[], OUT tests_function text, OUT tests_family text
)
 RETURNS record
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
BEGIN
  id := finding_id;
  IF cve_row_id IS NOT NULL THEN
    IF cve_published_id IS NULL THEN
      RAISE EXCEPTION 'Finding % is filed under no definition: its CVE is not one its tenant holds', finding_id
        USING ERRCODE = 'foreign_key_violation', CONSTRAINT = 'asset_evidence_cve_tenant_fk';
    END IF;
    id := cve_row_id;
    kind := 'vulnerability';
    code := cve_published_id;
    name := cve_published_id;
  ELSIF technique_external_id IS NOT NULL OR expectation_type IS NOT NULL THEN
    tests_function := CASE expectation_type WHEN 'prevention' THEN 'prevent' WHEN 'detection' THEN 'detect' END;
    IF technique_external_id IS NULL OR tests_function IS NULL THEN
      RAISE EXCEPTION 'Finding % is filed under no definition: its technique or its expectation type is unknown', finding_id USING ERRCODE = 'check_violation';
    END IF;
    kind := 'expectation';
    -- No security platform leaves the last segment empty, apart from the `unknown` OpenAEV sends.
    code := technique_external_id || ':' || expectation_type || ':' || coalesce(public.fit_defence_family(security_platform_type), '');
    name := technique_name;
    tests_techniques := ARRAY[technique_external_id];
    tests_family := public.fit_defence_family(security_platform_type);
  ELSIF misconfiguration_check = 'tls-pqc' THEN
    kind := CASE misconfiguration_kind WHEN 'unrecognised_line' THEN 'misconfiguration' ELSE 'expectation' END;
    -- A check's code says what passes, where its kind names the defect. The names are TLS_PQC_CHECK_NAMES.
    code := CASE misconfiguration_kind
      WHEN 'no_hybrid_key_exchange' THEN 'hybrid_key_exchange'
      WHEN 'legacy_protocol' THEN 'legacy_protocol_refused'
      WHEN 'no_tls13' THEN 'tls13_supported'
      WHEN 'ca_on_p256' THEN 'ca_off_p256'
      WHEN 'key_below_transition_floor' THEN 'key_above_transition_floor'
      WHEN 'weak_certificate' THEN 'certificate_not_weak'
      WHEN 'unrecognised_line' THEN 'unrecognised_line'
    END;
    name := CASE misconfiguration_kind
      WHEN 'no_hybrid_key_exchange' THEN 'Hybrid key exchange'
      WHEN 'legacy_protocol' THEN 'Legacy protocols refused'
      WHEN 'no_tls13' THEN 'TLS 1.3 supported'
      WHEN 'ca_on_p256' THEN 'CA off P-256'
      WHEN 'key_below_transition_floor' THEN 'Key above transition floor'
      WHEN 'weak_certificate' THEN 'Certificate not weak'
      WHEN 'unrecognised_line' THEN 'Unrecognised line'
    END;
    IF code IS NULL THEN
      RAISE EXCEPTION 'Finding % is filed under no definition: a tls-pqc finding of kind % is none of its checks', finding_id, misconfiguration_kind USING ERRCODE = 'check_violation';
    END IF;
  ELSIF misconfiguration_check IN ('openaev-weakness', 'xtm-one-weakness') THEN
    kind := 'misconfiguration';
    name := misconfiguration_detail;
  ELSE
    RAISE EXCEPTION 'Finding % is filed under no definition: it is no vulnerability, technique or misconfiguration a definition files', finding_id USING ERRCODE = 'check_violation';
  END IF;
  identifier := public.finding_definition_identifier(code, name);
  IF identifier IS NULL THEN
    RAISE EXCEPTION 'Finding % is filed under no definition: a % finding has no detail to name it', finding_id, misconfiguration_check USING ERRCODE = 'check_violation';
  END IF;
END
$function$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.asset_evidence_file_definition()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  cve_published_id text;
  technique_external_id text;
  technique_name text;
  d record;
BEGIN
  -- Filed already by the service, from the message the finding came in.
  IF NEW.definition_id IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.cve_id IS NOT NULL THEN
    SELECT c.cve_id INTO cve_published_id FROM public.cve c WHERE c.id = NEW.cve_id AND c.tenant_id = NEW.tenant_id;
  END IF;
  IF NEW.mitre_technique_id IS NOT NULL THEN
    SELECT t.external_id, t.name INTO technique_external_id, technique_name FROM public.mitre_techniques t WHERE t.id = NEW.mitre_technique_id;
  END IF;
  SELECT * INTO d FROM public.finding_definition_of(
    NEW.id, NEW.cve_id, cve_published_id, technique_external_id, technique_name, NEW.expectation_type, NEW.security_platform_type,
    NEW.misconfiguration_check, NEW.misconfiguration_kind, NEW.misconfiguration_detail
  );
  SELECT f.id INTO NEW.definition_id FROM public.finding_definitions f
  WHERE f.tenant_id = NEW.tenant_id AND f.kind = d.kind AND f.identifier = d.identifier;
  IF NEW.definition_id IS NULL THEN
    INSERT INTO public.finding_definitions AS f (id, tenant_id, kind, identifier, code, name, tests_techniques, tests_function, tests_family)
    VALUES (d.id, NEW.tenant_id, d.kind, d.identifier, d.code, d.name, d.tests_techniques, d.tests_function, d.tests_family)
    ON CONFLICT DO NOTHING
    RETURNING f.id INTO NEW.definition_id;
  END IF;
  -- Filed meanwhile by a transaction that has committed since.
  IF NEW.definition_id IS NULL THEN
    SELECT f.id INTO STRICT NEW.definition_id FROM public.finding_definitions f
    WHERE f.tenant_id = NEW.tenant_id AND f.kind = d.kind AND f.identifier = d.identifier;
  END IF;
  RETURN NEW;
END
$function$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.integration_settings_register_finding_source()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  INSERT INTO public.finding_source_registrations (id, tenant_id, connector_id, source, closes_itself)
  SELECT NEW.id, NEW.tenant_id, NEW.id, NEW.source, false
  WHERE NEW.source IN ('microsoft_graph', 'openaev')
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END
$function$;--> statement-breakpoint
-- The one writer of `finding_definition_mappings`. Each statement writing rules, rule techniques or
-- findings filing new definitions recomputes, in one pass, the values the enabled rules assert on
-- what it touched, writing and logging only the values that change. `app.mapping_cause`, set for the
-- transaction, names the cause where the operation alone does not, and recomputes every rule an update
-- touches, changed or not.
CREATE OR REPLACE FUNCTION public.apply_mapping_rules()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_setting text := nullif(current_setting('app.mapping_cause', true), '');
  v_by_definition boolean := false;
  v_ids uuid[];
  v_causes text[];
  v_deleted uuid;
  v_cause text;
  v_scope uuid[];
BEGIN
  IF TG_TABLE_NAME = 'measurement_rules' AND TG_OP = 'DELETE' THEN
    v_ids := ARRAY[OLD.id];
    v_causes := ARRAY[coalesce(v_setting, 'rule_deleted')];
    v_deleted := OLD.id;
  ELSIF TG_TABLE_NAME = 'measurement_rules' AND TG_OP = 'INSERT' THEN
    SELECT array_agg(n.id), array_agg(coalesce(v_setting, 'rule_created')) INTO v_ids, v_causes FROM new_rows n;
  ELSIF TG_TABLE_NAME = 'measurement_rules' THEN
    SELECT array_agg(n.id), array_agg(coalesce(v_setting, CASE
        WHEN o.kind IS NULL THEN 'carried_over'
        WHEN o.enabled AND NOT n.enabled THEN 'rule_disabled'
        WHEN n.enabled AND NOT o.enabled THEN 'rule_enabled'
        ELSE 'rule_edited'
      END))
    INTO v_ids, v_causes
    FROM new_rows n
    JOIN old_rows o ON o.id = n.id
    WHERE v_setting IS NOT NULL
      OR (n.enabled, n.capability_id, n.kind, n.code_pattern, n.tests_family, n.tests_function, n.measures, n.reach)
        IS DISTINCT FROM (o.enabled, o.capability_id, o.kind, o.code_pattern, o.tests_family, o.tests_function, o.measures, o.reach);
  ELSIF TG_TABLE_NAME = 'measurement_rule_techniques' AND TG_OP = 'INSERT' THEN
    SELECT array_agg(DISTINCT n.rule_id) INTO v_ids FROM new_rows n;
  ELSIF TG_TABLE_NAME = 'measurement_rule_techniques' AND TG_OP = 'DELETE' THEN
    SELECT array_agg(DISTINCT o.rule_id) INTO v_ids FROM old_rows o;
  ELSIF TG_TABLE_NAME = 'measurement_rule_techniques' THEN
    SELECT array_agg(DISTINCT u.rule_id) INTO v_ids FROM (SELECT rule_id FROM new_rows UNION SELECT rule_id FROM old_rows) u;
  ELSIF TG_TABLE_NAME = 'finding_definitions' THEN
    -- A definition the evidence trigger files is mapped once per statement of findings, below.
    IF pg_trigger_depth() > 1 THEN
      RETURN NULL;
    END IF;
    v_by_definition := true;
    SELECT array_agg(n.id) INTO v_ids
    FROM new_rows n
    WHERE EXISTS (
      SELECT 1 FROM public.measurement_rules r
      WHERE r.tenant_id = n.tenant_id AND r.kind = n.kind AND r.enabled
    );
  ELSE
    -- The findings of a statement: their definitions no value was ever written or logged for, among
    -- those an enabled rule may target.
    v_by_definition := true;
    SELECT array_agg(f.definition_id) INTO v_ids
    FROM (SELECT DISTINCT tenant_id, definition_id FROM new_rows) f
    JOIN public.finding_definitions d ON d.id = f.definition_id AND d.tenant_id = f.tenant_id
    WHERE EXISTS (
        SELECT 1 FROM public.measurement_rules r
        WHERE r.tenant_id = d.tenant_id AND r.kind = d.kind AND r.enabled
      )
      AND NOT EXISTS (SELECT 1 FROM public.finding_definition_mappings m WHERE m.definition_id = d.id)
      AND NOT EXISTS (SELECT 1 FROM public.finding_definition_mapping_changes c WHERE c.tenant_id = d.tenant_id AND c.definition_id = d.id);
  END IF;

  IF v_ids IS NULL THEN
    RETURN CASE WHEN TG_LEVEL = 'ROW' THEN OLD END;
  END IF;
  IF v_causes IS NULL THEN
    v_causes := array_fill(coalesce(v_setting, CASE WHEN v_by_definition THEN 'definition_filed' ELSE 'rule_edited' END), ARRAY[cardinality(v_ids)]);
  END IF;

  FOR v_cause, v_scope IN SELECT u.cause, array_agg(u.id) FROM unnest(v_ids, v_causes) AS u(id, cause) GROUP BY u.cause LOOP
    EXECUTE format($sql$
      WITH desired AS (
        SELECT r.tenant_id, d.id AS definition_id, r.id AS rule_id, r.capability_id, t.technique_external_id, t.function,
          coalesce(t.technique_external_id, '') AS technique_key, coalesce(t.function, '') AS function_key,
          r.measures AND t.technique_external_id IS NULL AS measures,
          CASE WHEN r.measures AND t.technique_external_id IS NULL THEN r.reach END AS reach
        FROM public.measurement_rules r
        JOIN public.tenants tn ON tn.id = r.tenant_id
        JOIN public.finding_definitions d ON d.tenant_id = r.tenant_id AND d.kind = r.kind
        CROSS JOIN LATERAL (
          SELECT NULL::text, NULL::text
          UNION ALL
          SELECT mt.technique_external_id, mt.function FROM public.measurement_rule_techniques mt WHERE mt.rule_id = r.id AND mt.tenant_id = r.tenant_id
        ) t (technique_external_id, function)
        WHERE %1$s = ANY($1) AND r.enabled AND r.id IS DISTINCT FROM $3
          AND (r.code_pattern IS NULL OR lower(d.identifier) LIKE public.mapping_rule_like(r.code_pattern) ESCAPE '\')
          AND (r.tests_family IS NULL OR d.tests_family = r.tests_family)
          AND (r.tests_function IS NULL OR d.tests_function = r.tests_function)
      ),
      held AS (
        SELECT m.id, m.definition_id, m.rule_id, m.capability_id, m.measures, m.reach,
          coalesce(m.technique_external_id, '') AS technique_key, coalesce(m.function, '') AS function_key
        FROM public.finding_definition_mappings m
        WHERE %2$s = ANY($1) AND m.origin = 'rule'
          AND EXISTS (SELECT 1 FROM public.tenants tn WHERE tn.id = m.tenant_id)
      ),
      fell AS (
        DELETE FROM public.finding_definition_mappings m
        USING held h
        WHERE m.id = h.id AND NOT EXISTS (
          SELECT 1 FROM desired x
          WHERE (x.definition_id, x.rule_id, x.capability_id, x.technique_key, x.function_key)
            = (h.definition_id, h.rule_id, h.capability_id, h.technique_key, h.function_key)
        )
        RETURNING m.tenant_id, m.definition_id, m.capability_id, m.technique_external_id, m.rule_id
      ),
      kept AS (
        UPDATE public.finding_definition_mappings m
        SET measures = x.measures, reach = x.reach, last_asserted_at = now()
        FROM held h
        JOIN desired x ON (x.definition_id, x.rule_id, x.capability_id, x.technique_key, x.function_key)
          = (h.definition_id, h.rule_id, h.capability_id, h.technique_key, h.function_key)
        WHERE m.id = h.id AND (h.measures, h.reach) IS DISTINCT FROM (x.measures, x.reach)
        RETURNING m.id
      ),
      added AS (
        INSERT INTO public.finding_definition_mappings AS m (id, tenant_id, definition_id, capability_id, technique_external_id, function, measures, reach, origin, rule_id)
        SELECT gen_random_uuid(), x.tenant_id, x.definition_id, x.capability_id, x.technique_external_id, x.function, x.measures, x.reach, 'rule', x.rule_id
        FROM desired x
        WHERE NOT EXISTS (
          SELECT 1 FROM held h
          WHERE (h.definition_id, h.rule_id, h.capability_id, h.technique_key, h.function_key)
            = (x.definition_id, x.rule_id, x.capability_id, x.technique_key, x.function_key)
        )
        ON CONFLICT DO NOTHING
        RETURNING m.tenant_id, m.definition_id, m.capability_id, m.technique_external_id, m.rule_id
      )
      INSERT INTO public.finding_definition_mapping_changes (id, tenant_id, definition_id, capability_id, technique_external_id, change, cause, origin, rule_id, rule_name)
      SELECT gen_random_uuid(), c.tenant_id, c.definition_id, c.capability_id, c.technique_external_id, c.change, $2, 'rule', c.rule_id, r.name
      FROM (
        SELECT a.*, 'added' AS change FROM added a
        UNION ALL
        SELECT f.*, 'fell' AS change FROM fell f
      ) c
      LEFT JOIN public.measurement_rules r ON r.id = c.rule_id
    $sql$,
      CASE WHEN v_by_definition THEN 'd.id' ELSE 'r.id' END,
      CASE WHEN v_by_definition THEN 'm.definition_id' ELSE 'm.rule_id' END)
    USING v_scope, v_cause, v_deleted;
  END LOOP;

  RETURN CASE WHEN TG_LEVEL = 'ROW' THEN OLD END;
END
$function$;--> statement-breakpoint
ALTER TABLE "finding_definitions" DROP CONSTRAINT "finding_definitions_identity_uq";--> statement-breakpoint
-- Definitions two namespaces held under one key merge into the oldest, which takes their findings,
-- the values a person removed from their mapping and its log; the rules map it again below.
CREATE TEMPORARY TABLE "finding_definition_rekey" AS
SELECT d."id", k."identifier",
  first_value(d."id") OVER (PARTITION BY d."tenant_id", d."kind", k."identifier" ORDER BY d."created_at", d."id") AS "survivor_id"
FROM "finding_definitions" d
CROSS JOIN LATERAL (SELECT public.finding_definition_identifier(d."code", d."name") AS "identifier") k;--> statement-breakpoint
UPDATE "asset_evidence" e SET "definition_id" = r."survivor_id"
FROM "finding_definition_rekey" r
WHERE e."definition_id" = r."id" AND r."id" <> r."survivor_id";--> statement-breakpoint
-- One removal per value across a merged group, the survivor's own first: two merged definitions may
-- hold the same one, and the unique index on the value is checked row by row.
DELETE FROM "finding_definition_mapping_removals" m
USING (
  SELECT o."id", row_number() OVER (
    PARTITION BY r."survivor_id", o."capability_id", o."technique_external_id"
    ORDER BY o."definition_id" = r."survivor_id" DESC, o."created_at", o."id"
  ) AS "rank"
  FROM "finding_definition_mapping_removals" o
  JOIN "finding_definition_rekey" r ON r."id" = o."definition_id"
) d
WHERE m."id" = d."id" AND d."rank" > 1;--> statement-breakpoint
UPDATE "finding_definition_mapping_removals" m SET "definition_id" = r."survivor_id"
FROM "finding_definition_rekey" r
WHERE m."definition_id" = r."id" AND r."id" <> r."survivor_id";--> statement-breakpoint
UPDATE "finding_definition_mapping_changes" c SET "definition_id" = r."survivor_id"
FROM "finding_definition_rekey" r
WHERE c."definition_id" = r."id" AND r."id" <> r."survivor_id";--> statement-breakpoint
DELETE FROM "finding_definitions" d
USING "finding_definition_rekey" r
WHERE d."id" = r."id" AND r."id" <> r."survivor_id";--> statement-breakpoint
UPDATE "finding_definitions" d SET "identifier" = r."identifier"
FROM "finding_definition_rekey" r
WHERE d."id" = r."id" AND d."identifier" IS DISTINCT FROM r."identifier";--> statement-breakpoint
DROP TABLE "finding_definition_rekey";--> statement-breakpoint
SELECT set_config('app.mapping_cause', 'carried_over', true);--> statement-breakpoint
-- The rule that measured every check of a namespace is one rule per check now, seeded at boot.
DELETE FROM "measurement_rules"
WHERE "is_default" AND "measures" AND "kind" = 'expectation' AND "namespace" = 'tls-pqc' AND "code_pattern" IS NULL;--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_condition_ck";--> statement-breakpoint
DROP INDEX "measurement_rules_definition_idx";--> statement-breakpoint
CREATE INDEX "measurement_rules_definition_idx" ON "measurement_rules" USING btree ("tenant_id","kind");--> statement-breakpoint
ALTER TABLE "finding_definitions" DROP COLUMN "namespace";--> statement-breakpoint
ALTER TABLE "finding_source_registrations" DROP COLUMN "namespaces";--> statement-breakpoint
ALTER TABLE "finding_source_registrations" DROP COLUMN "default_namespace";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "namespace";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" RENAME COLUMN "pushed_source" TO "sub_source";--> statement-breakpoint
-- The sub-source of the observations written before it was stored: OpenAEV's tls-pqc checks, and the tool
-- an XTM One push names in its key (`xtm_one:<tool>:<id>`).
ALTER TABLE "asset_evidence_sources" DISABLE TRIGGER "asset_evidence_sources_notify_data_changed";--> statement-breakpoint
UPDATE "asset_evidence_sources" s SET "sub_source" = 'tls-pqc'
FROM "asset_evidence" e
WHERE e."id" = s."asset_evidence_id" AND e."misconfiguration_check" = 'tls-pqc' AND s."source" = 'openaev' AND s."sub_source" IS NULL;--> statement-breakpoint
UPDATE "asset_evidence_sources" SET "sub_source" = split_part("source_finding_id", ':', 2)
WHERE "origin" = 'xtm_one' AND "sub_source" IS NULL AND split_part("source_finding_id", ':', 2) <> '';--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ENABLE TRIGGER "asset_evidence_sources_notify_data_changed";--> statement-breakpoint
ALTER TABLE "finding_definitions" ADD CONSTRAINT "finding_definitions_identity_uq" UNIQUE("tenant_id","kind","identifier");--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_condition_ck" CHECK ("measurement_rules"."kind" IS NOT NULL
    AND num_nonnulls("measurement_rules"."misconfiguration_check", "measurement_rules"."misconfiguration_kind") = CASE "measurement_rules"."type" WHEN 'misconfiguration' THEN 2 ELSE 0 END);--> statement-breakpoint
-- A rule without its namespace may target more definitions, and a merged definition more rules.
UPDATE "measurement_rules" SET "kind" = "kind";--> statement-breakpoint
SELECT set_config('app.mapping_cause', '', true);--> statement-breakpoint
ALTER TABLE "measurement_rules" ENABLE TRIGGER "measurement_rules_notify_data_changed";--> statement-breakpoint
ALTER TABLE "asset_evidence" ENABLE TRIGGER "asset_evidence_notify_data_changed";--> statement-breakpoint
ALTER TABLE "finding_definitions" ENABLE TRIGGER "finding_definitions_notify_data_changed";
