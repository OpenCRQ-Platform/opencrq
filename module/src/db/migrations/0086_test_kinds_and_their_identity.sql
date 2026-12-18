ALTER TABLE "asset_evidence_source_effects" DROP CONSTRAINT "asset_evidence_source_effects_value_uq";--> statement-breakpoint
ALTER TABLE "observation_rule_effects" DROP CONSTRAINT "observation_rule_effects_value_uq";--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_carriers" DROP CONSTRAINT "finding_definition_mapping_carriers_uq";--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" DROP CONSTRAINT "finding_definition_mappings_value_uq";--> statement-breakpoint
ALTER TABLE "unique_finding_scores" DROP CONSTRAINT "unique_finding_scores_group_uq";--> statement-breakpoint
ALTER TABLE "asset_evidence" DROP CONSTRAINT "asset_evidence_fk_exclusive_chk";--> statement-breakpoint
ALTER TABLE "finding_definitions" DROP CONSTRAINT "finding_definitions_kind_ck";--> statement-breakpoint
ALTER TABLE "finding_definitions" DROP CONSTRAINT "finding_definitions_tests_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_kind_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_tests_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_condition_ck";--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD COLUMN "attack_capability_id" uuid;--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD COLUMN "attack_function" text;--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD COLUMN "attack_technique" text;--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD COLUMN "attack_procedure_id" text;--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD COLUMN "check_name" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_source_effects" ADD COLUMN "procedure_id" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_source_effects" ADD COLUMN "technique_role" text;--> statement-breakpoint
ALTER TABLE "finding_definitions" ADD COLUMN "attack_capability_id" uuid;--> statement-breakpoint
ALTER TABLE "finding_definitions" ADD COLUMN "attack_function" text;--> statement-breakpoint
ALTER TABLE "finding_definitions" ADD COLUMN "attack_technique" text;--> statement-breakpoint
ALTER TABLE "finding_definitions" ADD COLUMN "attack_procedure_id" text;--> statement-breakpoint
ALTER TABLE "finding_definitions" ADD COLUMN "attack_procedure_name" text;--> statement-breakpoint
ALTER TABLE "observation_rule_effects" ADD COLUMN "procedure_id" text;--> statement-breakpoint
ALTER TABLE "observation_rule_effects" ADD COLUMN "technique_role" text;--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_carriers" ADD COLUMN "procedure_id" text;--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_carriers" ADD COLUMN "technique_role" text;--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_changes" ADD COLUMN "procedure_id" text;--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_changes" ADD COLUMN "technique_role" text;--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD COLUMN "procedure_id" text;--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD COLUMN "technique_role" text;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "tests_capability_id" uuid;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "tests_technique" text;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "tests_procedure_id" text;--> statement-breakpoint
ALTER TABLE "unique_finding_scores" ADD COLUMN "attack_capability_id" uuid;--> statement-breakpoint
ALTER TABLE "unique_finding_scores" ADD COLUMN "attack_function" text;--> statement-breakpoint
ALTER TABLE "unique_finding_scores" ADD COLUMN "attack_technique" text;--> statement-breakpoint
ALTER TABLE "unique_finding_scores" ADD COLUMN "attack_procedure_id" text;--> statement-breakpoint
ALTER TABLE "unique_finding_scores" ADD COLUMN "check_name" text;--> statement-breakpoint
-- A test takes its kind with the identity it has: one saying what it tests is an attack, any other a check.
UPDATE "finding_definitions"
SET "kind" = CASE WHEN "tests_techniques" IS NOT NULL OR "tests_function" IS NOT NULL OR "tests_family" IS NOT NULL THEN 'attack_simulation' ELSE 'compliance_check' END,
  "updated_at" = now()
WHERE "kind" = 'expectation';--> statement-breakpoint
-- A rule targets the checks when it names their tool, one of their codes, or matches checks of its tenant and no attack, and the attacks otherwise.
UPDATE "measurement_rules" r
SET "kind" = CASE
    WHEN r."tests_family" IS NOT NULL OR r."tests_function" IS NOT NULL THEN 'attack_simulation'
    WHEN r."sub_source" = 'tls-pqc'
      OR lower(regexp_replace(coalesce(r."code_value", ''), '\s', '', 'g')) IN ('hybrid_key_exchange', 'legacy_protocol_refused', 'tls13_supported', 'ca_off_p256', 'key_above_transition_floor', 'certificate_not_weak')
      THEN 'compliance_check'
    WHEN EXISTS (
        SELECT 1 FROM "finding_definitions" d
        WHERE d."tenant_id" = r."tenant_id" AND d."kind" = 'compliance_check'
          AND public.mapping_rule_text_matches(d."identifier", r."code_match", r."code_value")
          AND public.mapping_rule_text_matches(d."name", r."name_match", r."name_value"))
      AND NOT EXISTS (
        SELECT 1 FROM "finding_definitions" d
        WHERE d."tenant_id" = r."tenant_id" AND d."kind" = 'attack_simulation'
          AND public.mapping_rule_text_matches(d."identifier", r."code_match", r."code_value")
          AND public.mapping_rule_text_matches(d."name", r."name_match", r."name_value"))
      THEN 'compliance_check'
    ELSE 'attack_simulation'
  END,
  "updated_at" = now()
WHERE r."kind" = 'expectation';--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD CONSTRAINT "asset_evidence_attack_capability_id_control_capabilities_id_fk" FOREIGN KEY ("attack_capability_id") REFERENCES "public"."control_capabilities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_definitions" ADD CONSTRAINT "finding_definitions_attack_capability_id_control_capabilities_id_fk" FOREIGN KEY ("attack_capability_id") REFERENCES "public"."control_capabilities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_tests_capability_id_control_capabilities_id_fk" FOREIGN KEY ("tests_capability_id") REFERENCES "public"."control_capabilities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unique_finding_scores" ADD CONSTRAINT "unique_finding_scores_attack_capability_id_control_capabilities_id_fk" FOREIGN KEY ("attack_capability_id") REFERENCES "public"."control_capabilities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_evidence_attack_capability_idx" ON "asset_evidence" USING btree ("attack_capability_id") WHERE "asset_evidence"."attack_capability_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "finding_definitions_attack_capability_idx" ON "finding_definitions" USING btree ("attack_capability_id") WHERE "finding_definitions"."attack_capability_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "measurement_rules_tests_capability_idx" ON "measurement_rules" USING btree ("tests_capability_id") WHERE "measurement_rules"."tests_capability_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "unique_finding_scores_attack_capability_idx" ON "unique_finding_scores" USING btree ("attack_capability_id") WHERE "unique_finding_scores"."attack_capability_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_evidence_source_effects" ADD CONSTRAINT "asset_evidence_source_effects_value_uq" UNIQUE NULLS NOT DISTINCT("asset_evidence_source_id","capability_id","technique_external_id","function","procedure_id","technique_role");--> statement-breakpoint
ALTER TABLE "observation_rule_effects" ADD CONSTRAINT "observation_rule_effects_value_uq" UNIQUE NULLS NOT DISTINCT("asset_evidence_source_id","rule_id","capability_id","technique_external_id","function","procedure_id","technique_role");--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_carriers" ADD CONSTRAINT "finding_definition_mapping_carriers_uq" UNIQUE NULLS NOT DISTINCT("definition_id","capability_id","technique_external_id","function","procedure_id","technique_role","rule_id","source","rule_name","rule_mode","measures","reach");--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD CONSTRAINT "finding_definition_mappings_value_uq" UNIQUE NULLS NOT DISTINCT("definition_id","capability_id","technique_external_id","function","procedure_id","technique_role","origin","rule_id","source");--> statement-breakpoint
ALTER TABLE "unique_finding_scores" ADD CONSTRAINT "unique_finding_scores_group_uq" UNIQUE NULLS NOT DISTINCT("tenant_id","organization_id","cve_id","mitre_technique_id","expectation_type","misconfiguration_check","misconfiguration_kind","misconfiguration_detail","attack_capability_id","attack_function","attack_technique","attack_procedure_id","check_name");--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD CONSTRAINT "asset_evidence_attack_function_ck" CHECK ("asset_evidence"."attack_function" IN ('prevent', 'detect'));--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD CONSTRAINT "asset_evidence_fk_exclusive_chk" CHECK (("asset_evidence"."cve_id" IS NOT NULL AND "asset_evidence"."mitre_technique_id" IS NULL AND "asset_evidence"."expectation_type" IS NULL AND "asset_evidence"."misconfiguration_check" IS NULL AND "asset_evidence"."misconfiguration_kind" IS NULL AND "asset_evidence"."misconfiguration_port" IS NULL AND num_nonnulls("asset_evidence"."attack_capability_id", "asset_evidence"."attack_function", "asset_evidence"."attack_technique", "asset_evidence"."attack_procedure_id", "asset_evidence"."check_name") = 0)
    OR ("asset_evidence"."cve_id" IS NULL AND "asset_evidence"."mitre_technique_id" IS NOT NULL AND "asset_evidence"."expectation_type" IS NOT NULL AND "asset_evidence"."misconfiguration_check" IS NULL AND "asset_evidence"."misconfiguration_kind" IS NULL AND "asset_evidence"."misconfiguration_port" IS NULL AND num_nonnulls("asset_evidence"."attack_capability_id", "asset_evidence"."attack_function", "asset_evidence"."attack_technique", "asset_evidence"."attack_procedure_id", "asset_evidence"."check_name") = 0)
    OR ("asset_evidence"."cve_id" IS NULL AND "asset_evidence"."mitre_technique_id" IS NULL AND "asset_evidence"."expectation_type" IS NULL AND "asset_evidence"."misconfiguration_check" IS NOT NULL AND "asset_evidence"."misconfiguration_kind" IS NOT NULL AND num_nonnulls("asset_evidence"."attack_capability_id", "asset_evidence"."attack_function", "asset_evidence"."attack_technique", "asset_evidence"."attack_procedure_id", "asset_evidence"."check_name") = 0)
    OR (num_nonnulls("asset_evidence"."cve_id", "asset_evidence"."mitre_technique_id", "asset_evidence"."expectation_type", "asset_evidence"."misconfiguration_check", "asset_evidence"."misconfiguration_kind", "asset_evidence"."misconfiguration_port", "asset_evidence"."misconfiguration_detail", "asset_evidence"."check_name") = 0
      AND "asset_evidence"."attack_capability_id" IS NOT NULL
      AND ("asset_evidence"."attack_technique" IS NULL OR "asset_evidence"."attack_function" IS NOT NULL)
      AND ("asset_evidence"."attack_procedure_id" IS NULL OR "asset_evidence"."attack_technique" IS NOT NULL))
    OR (num_nonnulls("asset_evidence"."cve_id", "asset_evidence"."mitre_technique_id", "asset_evidence"."expectation_type", "asset_evidence"."misconfiguration_check", "asset_evidence"."misconfiguration_kind", "asset_evidence"."misconfiguration_port", "asset_evidence"."misconfiguration_detail", "asset_evidence"."attack_capability_id", "asset_evidence"."attack_function", "asset_evidence"."attack_technique", "asset_evidence"."attack_procedure_id") = 0
      AND "asset_evidence"."check_name" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "asset_evidence_source_effects" ADD CONSTRAINT "asset_evidence_source_effects_technique_role_ck" CHECK ("asset_evidence_source_effects"."technique_role" IN ('exploitation', 'primary_impact', 'secondary_impact'));--> statement-breakpoint
ALTER TABLE "asset_evidence_source_effects" ADD CONSTRAINT "asset_evidence_source_effects_procedure_ck" CHECK (("asset_evidence_source_effects"."procedure_id" IS NULL AND "asset_evidence_source_effects"."technique_role" IS NULL) OR "asset_evidence_source_effects"."technique_external_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "finding_definitions" ADD CONSTRAINT "finding_definitions_attack_function_ck" CHECK ("finding_definitions"."attack_function" IN ('prevent', 'detect'));--> statement-breakpoint
ALTER TABLE "finding_definitions" ADD CONSTRAINT "finding_definitions_attack_ck" CHECK (("finding_definitions"."kind" = 'attack_simulation' OR num_nonnulls("finding_definitions"."attack_capability_id", "finding_definitions"."attack_function", "finding_definitions"."attack_technique", "finding_definitions"."attack_procedure_id", "finding_definitions"."attack_procedure_name") = 0)
    AND ("finding_definitions"."attack_function" IS NULL OR "finding_definitions"."attack_capability_id" IS NOT NULL)
    AND ("finding_definitions"."attack_technique" IS NULL OR "finding_definitions"."attack_function" IS NOT NULL)
    AND ("finding_definitions"."attack_procedure_id" IS NULL OR "finding_definitions"."attack_technique" IS NOT NULL)
    AND ("finding_definitions"."attack_procedure_id" IS NULL) = ("finding_definitions"."attack_procedure_name" IS NULL));--> statement-breakpoint
ALTER TABLE "finding_definitions" ADD CONSTRAINT "finding_definitions_kind_ck" CHECK ("finding_definitions"."kind" IN ('vulnerability', 'misconfiguration', 'attack_simulation', 'compliance_check'));--> statement-breakpoint
ALTER TABLE "finding_definitions" ADD CONSTRAINT "finding_definitions_tests_ck" CHECK ("finding_definitions"."kind" IN ('attack_simulation', 'compliance_check') OR ("finding_definitions"."tests_techniques" IS NULL AND "finding_definitions"."tests_function" IS NULL AND "finding_definitions"."tests_family" IS NULL));--> statement-breakpoint
ALTER TABLE "observation_rule_effects" ADD CONSTRAINT "observation_rule_effects_technique_role_ck" CHECK ("observation_rule_effects"."technique_role" IN ('exploitation', 'primary_impact', 'secondary_impact'));--> statement-breakpoint
ALTER TABLE "observation_rule_effects" ADD CONSTRAINT "observation_rule_effects_procedure_ck" CHECK (("observation_rule_effects"."procedure_id" IS NULL AND "observation_rule_effects"."technique_role" IS NULL) OR "observation_rule_effects"."technique_external_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_carriers" ADD CONSTRAINT "finding_definition_mapping_carriers_technique_role_ck" CHECK ("finding_definition_mapping_carriers"."technique_role" IN ('exploitation', 'primary_impact', 'secondary_impact'));--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_carriers" ADD CONSTRAINT "finding_definition_mapping_carriers_procedure_ck" CHECK (("finding_definition_mapping_carriers"."procedure_id" IS NULL AND "finding_definition_mapping_carriers"."technique_role" IS NULL) OR "finding_definition_mapping_carriers"."technique_external_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD CONSTRAINT "finding_definition_mappings_technique_role_ck" CHECK ("finding_definition_mappings"."technique_role" IN ('exploitation', 'primary_impact', 'secondary_impact'));--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD CONSTRAINT "finding_definition_mappings_procedure_ck" CHECK (("finding_definition_mappings"."procedure_id" IS NULL AND "finding_definition_mappings"."technique_role" IS NULL) OR "finding_definition_mappings"."technique_external_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_attack_ck" CHECK (coalesce("measurement_rules"."kind" = 'attack_simulation', false) OR num_nonnulls("measurement_rules"."tests_capability_id", "measurement_rules"."tests_technique", "measurement_rules"."tests_procedure_id") = 0);--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_kind_ck" CHECK ("measurement_rules"."kind" IN ('vulnerability', 'misconfiguration', 'attack_simulation', 'compliance_check'));--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_tests_ck" CHECK ("measurement_rules"."kind" IN ('attack_simulation', 'compliance_check') OR ("measurement_rules"."tests_family" IS NULL AND "measurement_rules"."tests_function" IS NULL));--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_condition_ck" CHECK (num_nonnulls("measurement_rules"."source", "measurement_rules"."sub_source", "measurement_rules"."kind", "measurement_rules"."code_value", "measurement_rules"."name_value", "measurement_rules"."tests_family", "measurement_rules"."tests_function", "measurement_rules"."tests_capability_id", "measurement_rules"."tests_technique", "measurement_rules"."tests_procedure_id") > 0
    AND num_nonnulls("measurement_rules"."misconfiguration_check", "measurement_rules"."misconfiguration_kind") = CASE "measurement_rules"."type" WHEN 'misconfiguration' THEN 2 ELSE 0 END);--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.finding_definition_of(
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
    kind := 'attack_simulation';
    -- No security platform leaves the last segment empty, apart from the `unknown` OpenAEV sends.
    code := technique_external_id || ':' || expectation_type || ':' || coalesce(public.fit_defence_family(security_platform_type), '');
    name := technique_name;
    tests_techniques := ARRAY[technique_external_id];
    tests_family := public.fit_defence_family(security_platform_type);
  ELSIF misconfiguration_check = 'tls-pqc' THEN
    kind := CASE misconfiguration_kind WHEN 'unrecognised_line' THEN 'misconfiguration' ELSE 'compliance_check' END;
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
  ELSIF misconfiguration_check = 'outside-weakness' THEN
    -- Its detail is the code its source sent, else the name: filed under the code it then reads as.
    kind := 'misconfiguration';
    code := misconfiguration_detail;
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
CREATE OR REPLACE FUNCTION public.integration_settings_close_observations()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  UPDATE public.asset_evidence_sources s
  SET status = CASE WHEN d.kind IN ('attack_simulation', 'compliance_check') THEN 'retired' ELSE 'not_reported' END, updated_at = now()
  FROM public.asset_evidence e
  JOIN public.finding_definitions d ON d.id = e.definition_id
  WHERE s.connector_id = OLD.id
    AND e.id = s.asset_evidence_id
    AND s.status NOT IN ('not_reported', 'retired');
  RETURN OLD;
END
$function$;--> statement-breakpoint
-- The one writer of `finding_definition_mappings` besides `mapping_call_derive`: what the open
-- observations of a definition carry, the values their sources declared and the values the mapping
-- rules added when their message entered. An observation a `replace` rule entered on counts only for
-- its rules' values. Each statement writing what an observation carries, opening, closing or moving
-- one, or deleting one, recomputes the definitions it touches, and writes and logs only the values that
-- change. A rule's own writes touch none of it. Inside a call of the write path (`mapping_call_begin`),
-- the statements stay silent and the call derives once; a statement touching an observation the call
-- did not register is refused, since the call would never derive it.
-- Its statements are estimated far above what they cost, and compiling them would take longer than
-- running them.
CREATE OR REPLACE FUNCTION public.apply_mapping_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SET jit TO off
AS $function$
DECLARE
  v_ids uuid[];
  v_tenant uuid;
  -- The cause logged per origin of the value and per change, as the statement explains it.
  v_source_added text := 'source_asserted';
  v_source_fell text;
  v_rule_added text := 'rule_applied';
  v_rule_fell text;
BEGIN
  IF to_regclass('pg_temp.mapping_call_guard') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM pg_temp.mapping_call_guard WHERE open) THEN
      IF TG_TABLE_NAME IN ('asset_evidence_source_effects', 'observation_rule_effects') THEN
        -- A transition table a trigger does not declare cannot even be named, hence the nesting.
        IF TG_OP IN ('INSERT', 'UPDATE') THEN
          IF EXISTS (
            SELECT 1 FROM new_rows r
            WHERE NOT EXISTS (SELECT 1 FROM pg_temp.mapping_call_observations o WHERE o.id = r.asset_evidence_source_id)
          ) THEN
            RAISE EXCEPTION 'A call of the mapping writes what an observation it did not register carries';
          END IF;
        END IF;
        IF TG_OP IN ('DELETE', 'UPDATE') THEN
          IF EXISTS (
            SELECT 1 FROM old_rows r
            WHERE NOT EXISTS (SELECT 1 FROM pg_temp.mapping_call_observations o WHERE o.id = r.asset_evidence_source_id)
          ) THEN
            RAISE EXCEPTION 'A call of the mapping writes what an observation it did not register carries';
          END IF;
        END IF;
      ELSIF TG_TABLE_NAME = 'asset_evidence_sources' AND TG_OP = 'UPDATE' THEN
        IF EXISTS (
          SELECT 1 FROM new_rows r
          WHERE NOT EXISTS (SELECT 1 FROM pg_temp.mapping_call_observations o WHERE o.id = r.id)
        ) THEN
          RAISE EXCEPTION 'A call of the mapping writes an observation it did not register';
        END IF;
      ELSE
        RAISE EXCEPTION 'A call of the mapping deletes an observation or a finding';
      END IF;
      RETURN NULL;
    END IF;
  END IF;

  IF TG_TABLE_NAME IN ('asset_evidence_source_effects', 'observation_rule_effects') THEN
    -- A deleted observation takes what it carries along unseen here: its own delete recomputes.
    IF TG_OP = 'INSERT' THEN
      SELECT array_agg(DISTINCT e.definition_id) INTO v_ids
      FROM (SELECT DISTINCT tenant_id, asset_evidence_source_id FROM new_rows) fx
      JOIN public.asset_evidence_sources s ON s.id = fx.asset_evidence_source_id AND s.tenant_id = fx.tenant_id
      JOIN public.asset_evidence e ON e.id = s.asset_evidence_id AND e.tenant_id = s.tenant_id;
    ELSIF TG_OP = 'DELETE' THEN
      SELECT array_agg(DISTINCT e.definition_id) INTO v_ids
      FROM (SELECT DISTINCT tenant_id, asset_evidence_source_id FROM old_rows) fx
      JOIN public.asset_evidence_sources s ON s.id = fx.asset_evidence_source_id AND s.tenant_id = fx.tenant_id
      JOIN public.asset_evidence e ON e.id = s.asset_evidence_id AND e.tenant_id = s.tenant_id;
    ELSE
      SELECT array_agg(DISTINCT e.definition_id) INTO v_ids
      FROM (SELECT tenant_id, asset_evidence_source_id FROM new_rows UNION SELECT tenant_id, asset_evidence_source_id FROM old_rows) fx
      JOIN public.asset_evidence_sources s ON s.id = fx.asset_evidence_source_id AND s.tenant_id = fx.tenant_id
      JOIN public.asset_evidence e ON e.id = s.asset_evidence_id AND e.tenant_id = s.tenant_id;
    END IF;
    IF TG_TABLE_NAME = 'asset_evidence_source_effects' THEN
      v_source_fell := 'source_changed';
      v_rule_fell := 'source_changed';
    ELSE
      -- A source's value comes back when no `replace` rule entered on its observation any more.
      v_source_added := 'rule_no_longer_applies';
      v_source_fell := 'rule_replaces_sources';
      v_rule_fell := 'rule_no_longer_applies';
    END IF;
  ELSIF TG_TABLE_NAME = 'asset_evidence_sources' AND TG_OP = 'UPDATE' THEN
    v_source_fell := 'source_closed';
    v_rule_fell := 'source_closed';
    -- Every sync updates its observations: a tenant whose observations carry nothing pays no join.
    IF EXISTS (
      SELECT 1 FROM public.asset_evidence_source_effects fx
      WHERE fx.tenant_id IN (SELECT DISTINCT n.tenant_id FROM new_rows n)
    ) OR EXISTS (
      SELECT 1 FROM public.observation_rule_effects rx
      WHERE rx.tenant_id IN (SELECT DISTINCT n.tenant_id FROM new_rows n)
    ) THEN
      -- The opened, closed or moved observations first: a re-report rarely changes one.
      WITH flipped AS MATERIALIZED (
        SELECT n.id, n.tenant_id, n.asset_evidence_id, o.asset_evidence_id AS old_evidence_id
        FROM new_rows n
        JOIN old_rows o ON o.id = n.id
        WHERE (n.status = 'open') <> (o.status = 'open')
          OR (n.source, n.asset_evidence_id) IS DISTINCT FROM (o.source, o.asset_evidence_id)
      )
      SELECT array_agg(DISTINCT e.definition_id) INTO v_ids
      FROM flipped f
      JOIN public.asset_evidence e ON e.id IN (f.asset_evidence_id, f.old_evidence_id) AND e.tenant_id = f.tenant_id
      WHERE EXISTS (SELECT 1 FROM public.asset_evidence_source_effects fx WHERE fx.asset_evidence_source_id = f.id)
        OR EXISTS (SELECT 1 FROM public.observation_rule_effects rx WHERE rx.asset_evidence_source_id = f.id);
    END IF;
  ELSIF TG_TABLE_NAME = 'asset_evidence_sources' THEN
    v_source_fell := 'source_closed';
    v_rule_fell := 'source_closed';
    SELECT array_agg(DISTINCT e.definition_id) INTO v_ids
    FROM old_rows o
    JOIN public.asset_evidence e ON e.id = o.asset_evidence_id AND e.tenant_id = o.tenant_id
    WHERE EXISTS (
      SELECT 1 FROM public.finding_definition_mappings m
      WHERE m.tenant_id = e.tenant_id AND m.definition_id = e.definition_id
    );
  ELSE
    v_source_fell := 'source_closed';
    v_rule_fell := 'source_closed';
    SELECT array_agg(DISTINCT o.definition_id) INTO v_ids
    FROM old_rows o
    WHERE EXISTS (
      SELECT 1 FROM public.finding_definition_mappings m
      WHERE m.tenant_id = o.tenant_id AND m.definition_id = o.definition_id
    );
  END IF;

  IF v_ids IS NULL THEN
    RETURN NULL;
  END IF;

  -- A rule write takes this lock exclusively, so a message is applied against the rules as they stand
  -- before or after it, never in between.
  FOR v_tenant IN
    SELECT DISTINCT d.tenant_id FROM public.finding_definitions d WHERE d.id = ANY(v_ids) ORDER BY d.tenant_id
  LOOP
    PERFORM pg_advisory_xact_lock_shared(1568, hashtext(v_tenant::text));
  END LOOP;

  -- The definitions are held, then their values locked and the new ones inserted, in one order, so two
  -- passes on the same definitions wait on each other instead of deadlocking, and count what the other
  -- committed. Nothing else updates a definition, and a reference to one takes no conflicting lock.
  PERFORM 1 FROM public.finding_definitions d WHERE d.id = ANY(v_ids) ORDER BY d.id FOR NO KEY UPDATE;
  PERFORM 1 FROM public.finding_definition_mappings m
  WHERE m.definition_id = ANY(v_ids)
  ORDER BY m.definition_id, m.capability_id, m.technique_external_id NULLS FIRST, m.function NULLS FIRST, m.procedure_id NULLS FIRST, m.technique_role NULLS FIRST, m.rule_id NULLS FIRST, m.source NULLS FIRST
  FOR UPDATE;

  -- What the open observations of these definitions carry, counted again.
  DELETE FROM public.finding_definition_mapping_carriers b WHERE b.definition_id = ANY(v_ids);
  INSERT INTO public.finding_definition_mapping_carriers AS b (id, tenant_id, definition_id, capability_id, technique_external_id, function, procedure_id, technique_role, rule_id, source, rule_name, rule_mode, measures, reach, carriers, latest_reported_at)
  SELECT gen_random_uuid(), x.tenant_id, x.definition_id, x.capability_id, x.technique_external_id, x.function, x.procedure_id, x.technique_role, x.rule_id, x.source, x.rule_name, x.rule_mode, x.measures, x.reach, count(*), max(x.reported_at)
  FROM (
    SELECT s.tenant_id, e.definition_id, fx.capability_id, fx.technique_external_id, fx.function, fx.procedure_id, fx.technique_role, NULL::uuid AS rule_id, s.source,
      NULL::text AS rule_name, NULL::text AS rule_mode, fx.measures, fx.reach, s.last_reported_at AS reported_at
    FROM public.asset_evidence e
    JOIN public.tenants tn ON tn.id = e.tenant_id
    JOIN public.asset_evidence_sources s ON s.tenant_id = e.tenant_id AND s.asset_evidence_id = e.id
    JOIN public.asset_evidence_source_effects fx ON fx.asset_evidence_source_id = s.id AND fx.tenant_id = s.tenant_id
    WHERE e.definition_id = ANY(v_ids) AND s.status = 'open'
      AND NOT EXISTS (
        SELECT 1 FROM public.observation_rule_effects rx
        WHERE rx.asset_evidence_source_id = s.id AND rx.tenant_id = s.tenant_id AND rx.rule_mode = 'replace'
      )
    UNION ALL
    SELECT s.tenant_id, e.definition_id, rx.capability_id, rx.technique_external_id, rx.function, rx.procedure_id, rx.technique_role, rx.rule_id, NULL,
      rx.rule_name, rx.rule_mode, rx.measures, rx.reach, s.last_reported_at
    FROM public.asset_evidence e
    JOIN public.tenants tn ON tn.id = e.tenant_id
    JOIN public.asset_evidence_sources s ON s.tenant_id = e.tenant_id AND s.asset_evidence_id = e.id
    JOIN public.observation_rule_effects rx ON rx.asset_evidence_source_id = s.id AND rx.tenant_id = s.tenant_id
    WHERE e.definition_id = ANY(v_ids) AND s.status = 'open'
  ) x
  GROUP BY x.tenant_id, x.definition_id, x.capability_id, x.technique_external_id, x.function, x.procedure_id, x.technique_role, x.rule_id, x.source, x.rule_name, x.rule_mode, x.measures, x.reach;

  WITH desired AS (
    -- A source declares a value while one of its open observations on the definition carries it,
    -- through any of its connections, unless a `replace` rule entered on that observation; their
    -- reaches read as the lowest. A rule's value stands while an open observation carries it, under
    -- the name and mode the rule had when the latest of them entered.
    SELECT b.tenant_id, b.definition_id, b.rule_id,
      (array_agg(b.rule_name ORDER BY b.latest_reported_at DESC, b.rule_name))[1] AS rule_name,
      (array_agg(b.rule_mode ORDER BY b.latest_reported_at DESC, b.rule_mode))[1] AS rule_mode, b.source,
      b.capability_id, b.technique_external_id, b.function, b.procedure_id, b.technique_role,
      concat_ws('|', coalesce(b.technique_external_id, ''), coalesce(b.procedure_id, ''), coalesce(b.technique_role, '')) AS technique_key, coalesce(b.function, '') AS function_key,
      bool_or(b.measures) AS measures, min(b.reach) AS reach
    FROM public.finding_definition_mapping_carriers b
    WHERE b.definition_id = ANY(v_ids)
    GROUP BY b.tenant_id, b.definition_id, b.rule_id, b.source, b.capability_id, b.technique_external_id, b.function, b.procedure_id, b.technique_role
  ),
  held AS (
    SELECT m.id, m.definition_id, coalesce(m.rule_id::text, m.source) AS owner_key, m.capability_id, m.measures, m.reach, m.rule_name, m.rule_mode,
      concat_ws('|', coalesce(m.technique_external_id, ''), coalesce(m.procedure_id, ''), coalesce(m.technique_role, '')) AS technique_key, coalesce(m.function, '') AS function_key
    FROM public.finding_definition_mappings m
    WHERE m.definition_id = ANY(v_ids)
      AND EXISTS (SELECT 1 FROM public.tenants tn WHERE tn.id = m.tenant_id)
  ),
  -- A full join has no nested-loop plan: the two sides are hashed or merged whatever their estimates.
  paired AS (
    SELECT h.id AS held_id, h.measures AS held_measures, h.reach AS held_reach, h.rule_name AS held_rule_name, h.rule_mode AS held_rule_mode, x.*
    FROM (SELECT d.*, coalesce(d.rule_id::text, d.source) AS owner_key FROM desired d) x
    FULL JOIN held h
      ON (x.definition_id, x.owner_key, x.capability_id, x.technique_key, x.function_key)
        = (h.definition_id, h.owner_key, h.capability_id, h.technique_key, h.function_key)
  ),
  fell AS (
    DELETE FROM public.finding_definition_mappings m
    USING paired p
    WHERE m.id = p.held_id AND p.owner_key IS NULL
    RETURNING m.tenant_id, m.definition_id, m.capability_id, m.technique_external_id, m.procedure_id, m.technique_role, m.origin, m.rule_id, m.rule_name, m.source
  ),
  kept AS (
    UPDATE public.finding_definition_mappings m
    SET measures = p.measures, reach = p.reach, rule_name = p.rule_name, rule_mode = p.rule_mode,
      last_asserted_at = CASE WHEN (p.held_measures, p.held_reach) IS DISTINCT FROM (p.measures, p.reach) THEN now() ELSE m.last_asserted_at END
    FROM paired p
    WHERE m.id = p.held_id AND p.owner_key IS NOT NULL
      AND (p.held_measures, p.held_reach, p.held_rule_name, p.held_rule_mode) IS DISTINCT FROM (p.measures, p.reach, p.rule_name, p.rule_mode)
    RETURNING m.id
  ),
  added AS (
    INSERT INTO public.finding_definition_mappings AS m (id, tenant_id, definition_id, capability_id, technique_external_id, function, procedure_id, technique_role, measures, reach, origin, rule_id, rule_name, rule_mode, source)
    SELECT gen_random_uuid(), p.tenant_id, p.definition_id, p.capability_id, p.technique_external_id, p.function, p.procedure_id, p.technique_role, p.measures, p.reach,
      CASE WHEN p.rule_id IS NULL THEN 'source' ELSE 'rule' END, p.rule_id, p.rule_name, p.rule_mode, p.source
    FROM paired p
    WHERE p.held_id IS NULL
    ORDER BY p.definition_id, p.capability_id, p.technique_key, p.function_key, p.rule_id NULLS FIRST, p.source NULLS FIRST
    ON CONFLICT DO NOTHING
    RETURNING m.tenant_id, m.definition_id, m.capability_id, m.technique_external_id, m.procedure_id, m.technique_role, m.origin, m.rule_id, m.rule_name, m.source
  )
  INSERT INTO public.finding_definition_mapping_changes (id, tenant_id, definition_id, capability_id, technique_external_id, procedure_id, technique_role, change, cause, origin, rule_id, rule_name, source)
  SELECT gen_random_uuid(), c.tenant_id, c.definition_id, c.capability_id, c.technique_external_id, c.procedure_id, c.technique_role, c.change,
    CASE
      WHEN c.origin = 'source' AND c.change = 'added' THEN v_source_added
      WHEN c.origin = 'source' THEN v_source_fell
      WHEN c.change = 'added' THEN v_rule_added
      ELSE v_rule_fell
    END,
    c.origin, c.rule_id, c.rule_name, c.source
  FROM (
    SELECT a.*, 'added' AS change FROM added a
    UNION ALL
    SELECT f.*, 'fell' AS change FROM fell f
  ) c;

  RETURN NULL;
END
$function$;--> statement-breakpoint
-- Opens a call of the write path over the observations inserted in `finding_definition_mapping_calls`,
-- existing or not yet: what they carry and whether they are open is kept as it stands, and the
-- `apply_mapping_rules` triggers stay silent on them until `mapping_call_derive`. The state lives in
-- temporary tables of the session, emptied at the end of the transaction, and a transaction ending
-- with the call open fails. Every writer of an observation locks its finding first, so the kept state
-- is still the one the call overwrites. A call registered in several statements adds each to the same
-- call, as long as none of its writes came in between.
CREATE OR REPLACE FUNCTION public.mapping_call_begin()
 RETURNS trigger
 LANGUAGE plpgsql
 SET jit TO off
AS $function$
BEGIN
  IF to_regclass('pg_temp.mapping_call_guard') IS NULL THEN
    CREATE TEMPORARY TABLE mapping_call_guard (open boolean NOT NULL) ON COMMIT DELETE ROWS;
    CREATE CONSTRAINT TRIGGER mapping_call_guard_derived AFTER INSERT ON pg_temp.mapping_call_guard
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.mapping_call_refuse_underived();
    CREATE TEMPORARY TABLE mapping_call_observations (
      id uuid NOT NULL, tenant_id uuid NOT NULL, held boolean NOT NULL, open_before boolean, reported_before timestamptz
    ) ON COMMIT DELETE ROWS;
    CREATE TEMPORARY TABLE mapping_call_carried (
      observation_id uuid NOT NULL, rule_id uuid, rule_name text, rule_mode text, capability_id uuid NOT NULL,
      technique_external_id text, function text, procedure_id text, technique_role text, measures boolean NOT NULL, reach double precision
    ) ON COMMIT DELETE ROWS;
    CREATE TEMPORARY TABLE mapping_call_contributions (
      stage integer NOT NULL, tenant_id uuid NOT NULL, definition_id uuid NOT NULL, rule_id uuid, source text, owner_key text NOT NULL,
      capability_id uuid NOT NULL, technique_external_id text, function text, procedure_id text, technique_role text, technique_key text NOT NULL, function_key text NOT NULL,
      rule_name text, rule_mode text, measures boolean NOT NULL, reach double precision, reported_at timestamptz NOT NULL
    ) ON COMMIT DELETE ROWS;
    CREATE TEMPORARY TABLE mapping_call_keys (
      tenant_id uuid NOT NULL, definition_id uuid NOT NULL, rule_id uuid, source text, owner_key text NOT NULL,
      capability_id uuid NOT NULL, technique_external_id text, function text, procedure_id text, technique_role text, technique_key text NOT NULL, function_key text NOT NULL,
      c0 integer NOT NULL, c1 integer NOT NULL, c2 integer NOT NULL, c3 integer NOT NULL, c4 integer NOT NULL, c5 integer NOT NULL,
      touched_latest timestamptz, touched_name text, touched_mode text,
      before_total integer NOT NULL DEFAULT 0, drift boolean NOT NULL DEFAULT false, rebuild boolean NOT NULL DEFAULT false,
      use_touched boolean NOT NULL DEFAULT false
    ) ON COMMIT DELETE ROWS;
    CREATE TEMPORARY TABLE mapping_call_buckets (
      definition_id uuid NOT NULL, owner_key text NOT NULL, capability_id uuid NOT NULL, technique_key text NOT NULL, function_key text NOT NULL,
      bucket_key text NOT NULL, carriers integer NOT NULL, latest_reported_at timestamptz NOT NULL
    ) ON COMMIT DELETE ROWS;
    CREATE TEMPORARY TABLE mapping_call_tallies (
      definition_id uuid NOT NULL, owner_key text NOT NULL, capability_id uuid NOT NULL, technique_key text NOT NULL, function_key text NOT NULL,
      bucket_key text NOT NULL, rule_name text, rule_mode text, c0 integer NOT NULL, c5 integer NOT NULL, at_latest boolean NOT NULL DEFAULT false,
      reported_at timestamptz
    ) ON COMMIT DELETE ROWS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_temp.mapping_call_guard WHERE open) THEN
    -- A transaction may hold several calls one after the other: each starts from empty tables.
    DELETE FROM pg_temp.mapping_call_observations;
    DELETE FROM pg_temp.mapping_call_carried;
    DELETE FROM pg_temp.mapping_call_contributions;
    DELETE FROM pg_temp.mapping_call_keys;
    DELETE FROM pg_temp.mapping_call_buckets;
    DELETE FROM pg_temp.mapping_call_tallies;
    INSERT INTO pg_temp.mapping_call_guard (open) VALUES (true);
  END IF;
  INSERT INTO pg_temp.mapping_call_observations (id, tenant_id, held, open_before, reported_before)
  SELECT i.id, i.tenant_id, s.id IS NOT NULL, s.status = 'open', s.last_reported_at
  FROM new_rows i
  LEFT JOIN public.asset_evidence_sources s ON s.id = i.id AND s.tenant_id = i.tenant_id;
  INSERT INTO pg_temp.mapping_call_carried (observation_id, rule_id, rule_name, rule_mode, capability_id, technique_external_id, function, procedure_id, technique_role, measures, reach)
  SELECT rx.asset_evidence_source_id, rx.rule_id, rx.rule_name, rx.rule_mode, rx.capability_id, rx.technique_external_id, rx.function, rx.procedure_id, rx.technique_role, rx.measures, rx.reach
  FROM new_rows o
  JOIN public.observation_rule_effects rx ON rx.asset_evidence_source_id = o.id AND rx.tenant_id = o.tenant_id
  UNION ALL
  SELECT fx.asset_evidence_source_id, NULL, NULL, NULL, fx.capability_id, fx.technique_external_id, fx.function, fx.procedure_id, fx.technique_role, fx.measures, fx.reach
  FROM new_rows o
  JOIN public.asset_evidence_source_effects fx ON fx.asset_evidence_source_id = o.id AND fx.tenant_id = o.tenant_id;
  RETURN NULL;
END
$function$;--> statement-breakpoint
-- Derives, when the call's observations leave `finding_definition_mapping_calls`, once what the open call changed, from what its observations carried when it opened and what
-- they carry now, and from the counts of what the definitions' other observations carry, never read
-- one by one. A value is written and logged only when it stands differently from when the call opened;
-- its cause is the one the last of the call's statements to move it would have logged: the rules of
-- the held observations, then their sources, their reports, the rules of the new ones, their sources.
-- A rule's name and mode are those of the latest report carrying the value, which is the call's own
-- unless another report as recent carries another name: those values are counted again from their
-- observations. The sync clock is taken never to run backwards.
CREATE OR REPLACE FUNCTION public.mapping_call_derive()
 RETURNS trigger
 LANGUAGE plpgsql
 SET jit TO off
AS $function$
DECLARE
  v_tenant uuid;
BEGIN
  -- A tenant's deletion empties the table too, with no call open.
  IF to_regclass('pg_temp.mapping_call_guard') IS NULL THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_temp.mapping_call_guard WHERE open) THEN
    RETURN NULL;
  END IF;

  -- What each observation carried at each step of the call, 0 when it opened, 5 when it ends.
  INSERT INTO pg_temp.mapping_call_contributions (stage, tenant_id, definition_id, rule_id, source, owner_key, capability_id, technique_external_id, function, procedure_id, technique_role,
    technique_key, function_key, rule_name, rule_mode, measures, reach, reported_at)
  WITH o AS MATERIALIZED (
    SELECT r.id, r.tenant_id, r.held, r.open_before, r.reported_before, s.status = 'open' AS open_after, s.last_reported_at AS reported_after,
      s.source, e.definition_id
    FROM pg_temp.mapping_call_observations r
    JOIN public.asset_evidence_sources s ON s.id = r.id AND s.tenant_id = r.tenant_id
    JOIN public.asset_evidence e ON e.id = s.asset_evidence_id AND e.tenant_id = s.tenant_id
  ),
  carried AS MATERIALIZED (
    SELECT 'b' AS side, c.observation_id, c.rule_id, c.rule_name, c.rule_mode, c.capability_id, c.technique_external_id, c.function, c.procedure_id, c.technique_role, c.measures, c.reach
    FROM pg_temp.mapping_call_carried c
    UNION ALL
    SELECT 'a', rx.asset_evidence_source_id, rx.rule_id, rx.rule_name, rx.rule_mode, rx.capability_id, rx.technique_external_id, rx.function, rx.procedure_id, rx.technique_role, rx.measures, rx.reach
    FROM o JOIN public.observation_rule_effects rx ON rx.asset_evidence_source_id = o.id AND rx.tenant_id = o.tenant_id
    UNION ALL
    SELECT 'a', fx.asset_evidence_source_id, NULL, NULL, NULL, fx.capability_id, fx.technique_external_id, fx.function, fx.procedure_id, fx.technique_role, fx.measures, fx.reach
    FROM o JOIN public.asset_evidence_source_effects fx ON fx.asset_evidence_source_id = o.id AND fx.tenant_id = o.tenant_id
  ),
  replaced AS (
    SELECT c.observation_id,
      bool_or(c.side = 'b' AND c.rule_mode = 'replace') AS before,
      bool_or(c.side = 'a' AND c.rule_mode = 'replace') AS after
    FROM carried c
    GROUP BY c.observation_id
  ),
  -- The held observations' rules are written first, then their sources, then their reports; the new
  -- observations' rules and sources after them.
  stages AS (
    SELECT o.*, k.stage,
      CASE WHEN o.held AND k.stage <= 2 THEN o.open_before ELSE o.open_after END AS open,
      CASE WHEN o.held THEN CASE WHEN k.stage = 0 THEN 'b' ELSE 'a' END WHEN k.stage >= 4 THEN 'a' END AS rule_side,
      CASE WHEN o.held THEN CASE WHEN k.stage <= 1 THEN 'b' ELSE 'a' END WHEN k.stage = 5 THEN 'a' END AS source_side,
      CASE WHEN o.held AND k.stage <= 2 THEN o.reported_before ELSE o.reported_after END AS reported_at
    FROM o CROSS JOIN generate_series(0, 5) k(stage)
  )
  SELECT st.stage, st.tenant_id, st.definition_id, c.rule_id, CASE WHEN c.rule_id IS NULL THEN st.source END,
    coalesce(c.rule_id::text, st.source), c.capability_id, c.technique_external_id, c.function, c.procedure_id, c.technique_role,
    concat_ws('|', coalesce(c.technique_external_id, ''), coalesce(c.procedure_id, ''), coalesce(c.technique_role, '')), coalesce(c.function, ''), c.rule_name, c.rule_mode, c.measures, c.reach, st.reported_at
  FROM stages st
  JOIN carried c ON c.observation_id = st.id
  LEFT JOIN replaced r ON r.observation_id = st.id
  WHERE st.open
    AND CASE
      WHEN c.rule_id IS NOT NULL THEN c.side = st.rule_side
      ELSE c.side = st.source_side
        AND NOT coalesce(CASE st.rule_side WHEN 'b' THEN r.before WHEN 'a' THEN r.after END, false)
    END;

  IF NOT EXISTS (SELECT 1 FROM pg_temp.mapping_call_contributions) THEN
    UPDATE pg_temp.mapping_call_guard SET open = false;
    RETURN NULL;
  END IF;

  FOR v_tenant IN SELECT DISTINCT c.tenant_id FROM pg_temp.mapping_call_contributions c ORDER BY c.tenant_id
  LOOP
    PERFORM pg_advisory_xact_lock_shared(1568, hashtext(v_tenant::text));
  END LOOP;

  -- The order `apply_mapping_rules` locks in.
  PERFORM 1 FROM public.finding_definitions d
  WHERE d.id IN (SELECT DISTINCT c.definition_id FROM pg_temp.mapping_call_contributions c)
  ORDER BY d.id
  FOR NO KEY UPDATE;
  PERFORM 1 FROM public.finding_definition_mappings m
  WHERE m.definition_id IN (SELECT DISTINCT c.definition_id FROM pg_temp.mapping_call_contributions c)
  ORDER BY m.definition_id, m.capability_id, m.technique_external_id NULLS FIRST, m.function NULLS FIRST, m.procedure_id NULLS FIRST, m.technique_role NULLS FIRST, m.rule_id NULLS FIRST, m.source NULLS FIRST
  FOR UPDATE;

  INSERT INTO pg_temp.mapping_call_keys (tenant_id, definition_id, rule_id, source, owner_key, capability_id, technique_external_id, function, procedure_id, technique_role, technique_key, function_key,
    c0, c1, c2, c3, c4, c5, touched_latest)
  SELECT c.tenant_id, c.definition_id, c.rule_id, c.source, c.owner_key, c.capability_id, c.technique_external_id, c.function, c.procedure_id, c.technique_role, c.technique_key, c.function_key,
    count(*) FILTER (WHERE c.stage = 0), count(*) FILTER (WHERE c.stage = 1), count(*) FILTER (WHERE c.stage = 2),
    count(*) FILTER (WHERE c.stage = 3), count(*) FILTER (WHERE c.stage = 4), count(*) FILTER (WHERE c.stage = 5),
    max(c.reported_at) FILTER (WHERE c.stage = 5)
  FROM pg_temp.mapping_call_contributions c
  GROUP BY c.tenant_id, c.definition_id, c.rule_id, c.source, c.owner_key, c.capability_id, c.technique_external_id, c.function, c.procedure_id, c.technique_role, c.technique_key, c.function_key;

  -- What a value is counted with, folded into one text so that it joins on a plain equality.
  INSERT INTO pg_temp.mapping_call_buckets (definition_id, owner_key, capability_id, technique_key, function_key, bucket_key, carriers, latest_reported_at)
  SELECT b.definition_id, coalesce(b.rule_id::text, b.source), b.capability_id, concat_ws('|', coalesce(b.technique_external_id, ''), coalesce(b.procedure_id, ''), coalesce(b.technique_role, '')), coalesce(b.function, ''),
    concat_ws('|', coalesce(b.rule_name, '-'), coalesce(b.rule_mode, '-'), b.measures, coalesce(b.reach::text, '-')), b.carriers, b.latest_reported_at
  FROM (SELECT DISTINCT k.definition_id, k.capability_id FROM pg_temp.mapping_call_keys k) k
  JOIN public.finding_definition_mapping_carriers b ON b.definition_id = k.definition_id AND b.capability_id = k.capability_id;

  INSERT INTO pg_temp.mapping_call_tallies (definition_id, owner_key, capability_id, technique_key, function_key, bucket_key, rule_name, rule_mode, c0, c5, reported_at)
  SELECT c.definition_id, c.owner_key, c.capability_id, c.technique_key, c.function_key, concat_ws('|', coalesce(c.rule_name, '-'), coalesce(c.rule_mode, '-'), c.measures, coalesce(c.reach::text, '-')), c.rule_name, c.rule_mode,
    count(*) FILTER (WHERE c.stage = 0), count(*) FILTER (WHERE c.stage = 5), max(c.reported_at) FILTER (WHERE c.stage = 5)
  FROM pg_temp.mapping_call_contributions c
  WHERE c.stage IN (0, 5)
  GROUP BY c.definition_id, c.owner_key, c.capability_id, c.technique_key, c.function_key, concat_ws('|', coalesce(c.rule_name, '-'), coalesce(c.rule_mode, '-'), c.measures, coalesce(c.reach::text, '-')), c.rule_name, c.rule_mode;

  -- The call's own name and mode, among its latest reports.
  UPDATE pg_temp.mapping_call_tallies t
  SET at_latest = true
  FROM pg_temp.mapping_call_keys k
  WHERE (t.definition_id, t.owner_key, t.capability_id, t.technique_key, t.function_key) = (k.definition_id, k.owner_key, k.capability_id, k.technique_key, k.function_key) AND t.reported_at = k.touched_latest;
  UPDATE pg_temp.mapping_call_keys k
  SET touched_name = t.rule_name, touched_mode = t.rule_mode
  FROM (
    SELECT t.definition_id, t.owner_key, t.capability_id, t.technique_key, t.function_key, min(t.rule_name) AS rule_name, min(t.rule_mode) AS rule_mode
    FROM pg_temp.mapping_call_tallies t
    WHERE t.at_latest
    GROUP BY t.definition_id, t.owner_key, t.capability_id, t.technique_key, t.function_key
  ) t
  WHERE (k.definition_id, k.owner_key, k.capability_id, k.technique_key, k.function_key) = (t.definition_id, t.owner_key, t.capability_id, t.technique_key, t.function_key);

  -- A value counted below what the call found its observations carrying is counted again.
  UPDATE pg_temp.mapping_call_keys k
  SET before_total = b.total
  FROM (
    SELECT b.definition_id, b.owner_key, b.capability_id, b.technique_key, b.function_key, sum(b.carriers)::integer AS total
    FROM pg_temp.mapping_call_buckets b
    GROUP BY b.definition_id, b.owner_key, b.capability_id, b.technique_key, b.function_key
  ) b
  WHERE (k.definition_id, k.owner_key, k.capability_id, k.technique_key, k.function_key) = (b.definition_id, b.owner_key, b.capability_id, b.technique_key, b.function_key);
  UPDATE pg_temp.mapping_call_keys k
  SET drift = true
  WHERE k.before_total < k.c0
    OR EXISTS (
      SELECT 1 FROM pg_temp.mapping_call_tallies t
      LEFT JOIN pg_temp.mapping_call_buckets b ON (b.definition_id, b.owner_key, b.capability_id, b.technique_key, b.function_key) = (t.definition_id, t.owner_key, t.capability_id, t.technique_key, t.function_key) AND b.bucket_key = t.bucket_key
      WHERE (t.definition_id, t.owner_key, t.capability_id, t.technique_key, t.function_key) = (k.definition_id, k.owner_key, k.capability_id, k.technique_key, k.function_key) AND t.c0 > coalesce(b.carriers, 0)
    );

  -- The counts move by what the call's observations stopped and started carrying.
  WITH delta AS (
    SELECT c.tenant_id, c.definition_id, c.capability_id, c.technique_external_id, c.function, c.procedure_id, c.technique_role, c.rule_id, c.source, c.rule_name, c.rule_mode, c.measures, c.reach,
      count(*) FILTER (WHERE c.stage = 5) - count(*) FILTER (WHERE c.stage = 0) AS change,
      max(c.reported_at) FILTER (WHERE c.stage = 5) AS reported_at
    FROM pg_temp.mapping_call_contributions c
    JOIN pg_temp.mapping_call_keys k
      ON (k.definition_id, k.owner_key, k.capability_id, k.technique_key, k.function_key) = (c.definition_id, c.owner_key, c.capability_id, c.technique_key, c.function_key)
    WHERE c.stage IN (0, 5) AND NOT k.drift
    GROUP BY c.tenant_id, c.definition_id, c.capability_id, c.technique_external_id, c.function, c.procedure_id, c.technique_role, c.rule_id, c.source, c.rule_name, c.rule_mode, c.measures, c.reach
  )
  INSERT INTO public.finding_definition_mapping_carriers AS b (id, tenant_id, definition_id, capability_id, technique_external_id, function, procedure_id, technique_role, rule_id, source, rule_name, rule_mode, measures, reach, carriers, latest_reported_at)
  SELECT gen_random_uuid(), d.tenant_id, d.definition_id, d.capability_id, d.technique_external_id, d.function, d.procedure_id, d.technique_role, d.rule_id, d.source, d.rule_name, d.rule_mode, d.measures, d.reach,
    d.change, coalesce(d.reported_at, '-infinity')
  FROM delta d
  WHERE d.change <> 0 OR d.reported_at IS NOT NULL
  ORDER BY d.definition_id, d.capability_id, d.technique_external_id NULLS FIRST, d.function NULLS FIRST, d.procedure_id NULLS FIRST, d.technique_role NULLS FIRST, d.rule_id NULLS FIRST, d.source NULLS FIRST,
    d.rule_name NULLS FIRST, d.rule_mode NULLS FIRST, d.measures, d.reach NULLS FIRST
  ON CONFLICT ON CONSTRAINT finding_definition_mapping_carriers_uq DO UPDATE
    SET carriers = b.carriers + excluded.carriers, latest_reported_at = greatest(b.latest_reported_at, excluded.latest_reported_at)
    WHERE (b.carriers + excluded.carriers, greatest(b.latest_reported_at, excluded.latest_reported_at)) IS DISTINCT FROM (b.carriers, b.latest_reported_at);

  DELETE FROM public.finding_definition_mapping_carriers b
  USING (SELECT DISTINCT k.definition_id, k.capability_id FROM pg_temp.mapping_call_keys k) k
  WHERE b.definition_id = k.definition_id AND b.capability_id = k.capability_id AND b.carriers <= 0;

  -- The call's own name and mode stand when no report the call did not make is as recent with another,
  -- or when one name and mode is left; any other rule value is counted again.
  UPDATE pg_temp.mapping_call_keys k
  SET use_touched = k.touched_latest IS NOT NULL AND NOT x.blocked,
    rebuild = k.drift OR (k.rule_id IS NOT NULL AND x.live AND NOT (k.touched_latest IS NOT NULL AND NOT x.blocked) AND x.pairs > 1)
  FROM (
    SELECT k2.definition_id, k2.owner_key, k2.capability_id, k2.technique_key, k2.function_key,
      count(b.id) > 0 AS live,
      count(DISTINCT (b.rule_name, b.rule_mode)) AS pairs,
      coalesce(bool_or(
        b.carriers > coalesce(t.c5, 0)
        AND NOT coalesce(bb.latest_reported_at < k2.touched_latest OR (bb.latest_reported_at <= k2.touched_latest AND p.rule_name IS NOT NULL), false)
      ), false) AS blocked
    FROM pg_temp.mapping_call_keys k2
    LEFT JOIN public.finding_definition_mapping_carriers b
      ON b.definition_id = k2.definition_id AND b.capability_id = k2.capability_id
        AND coalesce(b.rule_id::text, b.source) = k2.owner_key
        AND concat_ws('|', coalesce(b.technique_external_id, ''), coalesce(b.procedure_id, ''), coalesce(b.technique_role, '')) = k2.technique_key AND coalesce(b.function, '') = k2.function_key
    LEFT JOIN pg_temp.mapping_call_tallies t ON (t.definition_id, t.owner_key, t.capability_id, t.technique_key, t.function_key) = (k2.definition_id, k2.owner_key, k2.capability_id, k2.technique_key, k2.function_key) AND t.bucket_key = concat_ws('|', coalesce(b.rule_name, '-'), coalesce(b.rule_mode, '-'), b.measures, coalesce(b.reach::text, '-'))
    LEFT JOIN pg_temp.mapping_call_buckets bb ON (bb.definition_id, bb.owner_key, bb.capability_id, bb.technique_key, bb.function_key) = (k2.definition_id, k2.owner_key, k2.capability_id, k2.technique_key, k2.function_key) AND bb.bucket_key = concat_ws('|', coalesce(b.rule_name, '-'), coalesce(b.rule_mode, '-'), b.measures, coalesce(b.reach::text, '-'))
    LEFT JOIN (
      SELECT DISTINCT t.definition_id, t.owner_key, t.capability_id, t.technique_key, t.function_key, t.rule_name, t.rule_mode
      FROM pg_temp.mapping_call_tallies t
      WHERE t.at_latest
    ) p ON (p.definition_id, p.owner_key, p.capability_id, p.technique_key, p.function_key) = (k2.definition_id, k2.owner_key, k2.capability_id, k2.technique_key, k2.function_key) AND (p.rule_name, p.rule_mode) = (b.rule_name, b.rule_mode)
    GROUP BY k2.definition_id, k2.owner_key, k2.capability_id, k2.technique_key, k2.function_key
  ) x
  WHERE (k.definition_id, k.owner_key, k.capability_id, k.technique_key, k.function_key) = (x.definition_id, x.owner_key, x.capability_id, x.technique_key, x.function_key);

  IF EXISTS (SELECT 1 FROM pg_temp.mapping_call_keys k WHERE k.rebuild) THEN
    DELETE FROM public.finding_definition_mapping_carriers b
    USING pg_temp.mapping_call_keys k
    WHERE k.rebuild AND b.definition_id = k.definition_id AND b.capability_id = k.capability_id
      AND coalesce(b.rule_id::text, b.source) = k.owner_key
      AND concat_ws('|', coalesce(b.technique_external_id, ''), coalesce(b.procedure_id, ''), coalesce(b.technique_role, '')) = k.technique_key AND coalesce(b.function, '') = k.function_key;
    INSERT INTO public.finding_definition_mapping_carriers AS b (id, tenant_id, definition_id, capability_id, technique_external_id, function, procedure_id, technique_role, rule_id, source, rule_name, rule_mode, measures, reach, carriers, latest_reported_at)
    SELECT gen_random_uuid(), x.tenant_id, x.definition_id, x.capability_id, x.technique_external_id, x.function, x.procedure_id, x.technique_role, x.rule_id, x.source, x.rule_name, x.rule_mode, x.measures, x.reach, count(*), max(x.reported_at)
    FROM (
      SELECT s.tenant_id, e.definition_id, fx.capability_id, fx.technique_external_id, fx.function, fx.procedure_id, fx.technique_role, NULL::uuid AS rule_id, s.source,
        NULL::text AS rule_name, NULL::text AS rule_mode, fx.measures, fx.reach, s.last_reported_at AS reported_at
      FROM pg_temp.mapping_call_keys k
      JOIN public.asset_evidence e ON e.definition_id = k.definition_id AND e.tenant_id = k.tenant_id
      JOIN public.asset_evidence_sources s ON s.tenant_id = e.tenant_id AND s.asset_evidence_id = e.id AND s.source = k.source
      JOIN public.asset_evidence_source_effects fx ON fx.asset_evidence_source_id = s.id AND fx.tenant_id = s.tenant_id
        AND fx.capability_id = k.capability_id AND concat_ws('|', coalesce(fx.technique_external_id, ''), coalesce(fx.procedure_id, ''), coalesce(fx.technique_role, '')) = k.technique_key AND coalesce(fx.function, '') = k.function_key
      WHERE k.rebuild AND k.rule_id IS NULL AND s.status = 'open'
        AND NOT EXISTS (
          SELECT 1 FROM public.observation_rule_effects rx
          WHERE rx.asset_evidence_source_id = s.id AND rx.tenant_id = s.tenant_id AND rx.rule_mode = 'replace'
        )
      UNION ALL
      SELECT s.tenant_id, e.definition_id, rx.capability_id, rx.technique_external_id, rx.function, rx.procedure_id, rx.technique_role, rx.rule_id, NULL,
        rx.rule_name, rx.rule_mode, rx.measures, rx.reach, s.last_reported_at
      FROM pg_temp.mapping_call_keys k
      JOIN public.asset_evidence e ON e.definition_id = k.definition_id AND e.tenant_id = k.tenant_id
      JOIN public.asset_evidence_sources s ON s.tenant_id = e.tenant_id AND s.asset_evidence_id = e.id
      JOIN public.observation_rule_effects rx ON rx.asset_evidence_source_id = s.id AND rx.tenant_id = s.tenant_id
        AND rx.rule_id = k.rule_id AND rx.capability_id = k.capability_id
        AND concat_ws('|', coalesce(rx.technique_external_id, ''), coalesce(rx.procedure_id, ''), coalesce(rx.technique_role, '')) = k.technique_key AND coalesce(rx.function, '') = k.function_key
      WHERE k.rebuild AND k.rule_id IS NOT NULL AND s.status = 'open'
    ) x
    GROUP BY x.tenant_id, x.definition_id, x.capability_id, x.technique_external_id, x.function, x.procedure_id, x.technique_role, x.rule_id, x.source, x.rule_name, x.rule_mode, x.measures, x.reach;
  END IF;

  WITH desired AS (
    SELECT k.definition_id, k.owner_key, k.capability_id, k.technique_key, k.function_key,
      bool_or(b.measures) AS measures, min(b.reach) AS reach,
      CASE WHEN bool_and(k.use_touched AND NOT k.rebuild) THEN min(k.touched_name)
        ELSE (array_agg(b.rule_name ORDER BY b.latest_reported_at DESC, b.rule_name))[1] END AS rule_name,
      CASE WHEN bool_and(k.use_touched AND NOT k.rebuild) THEN min(k.touched_mode)
        ELSE (array_agg(b.rule_mode ORDER BY b.latest_reported_at DESC, b.rule_mode))[1] END AS rule_mode
    FROM pg_temp.mapping_call_keys k
    JOIN public.finding_definition_mapping_carriers b
      ON b.definition_id = k.definition_id AND b.capability_id = k.capability_id
        AND coalesce(b.rule_id::text, b.source) = k.owner_key
        AND concat_ws('|', coalesce(b.technique_external_id, ''), coalesce(b.procedure_id, ''), coalesce(b.technique_role, '')) = k.technique_key AND coalesce(b.function, '') = k.function_key
    GROUP BY k.definition_id, k.owner_key, k.capability_id, k.technique_key, k.function_key
  ),
  held AS (
    SELECT m.id, m.definition_id, coalesce(m.rule_id::text, m.source) AS owner_key, m.capability_id, m.measures, m.reach, m.rule_name, m.rule_mode,
      concat_ws('|', coalesce(m.technique_external_id, ''), coalesce(m.procedure_id, ''), coalesce(m.technique_role, '')) AS technique_key, coalesce(m.function, '') AS function_key
    FROM pg_temp.mapping_call_keys k
    JOIN public.finding_definition_mappings m
      ON m.definition_id = k.definition_id AND m.capability_id = k.capability_id
        AND coalesce(m.rule_id::text, m.source) = k.owner_key
        AND concat_ws('|', coalesce(m.technique_external_id, ''), coalesce(m.procedure_id, ''), coalesce(m.technique_role, '')) = k.technique_key AND coalesce(m.function, '') = k.function_key
  ),
  paired AS (
    SELECT k.tenant_id, k.definition_id, k.rule_id, k.source, k.capability_id, k.technique_external_id, k.function, k.procedure_id, k.technique_role, k.technique_key, k.function_key,
      h.id AS held_id, h.measures AS held_measures, h.reach AS held_reach, h.rule_name AS held_rule_name, h.rule_mode AS held_rule_mode,
      d.owner_key AS desired_owner_key, d.measures, d.reach, d.rule_name, d.rule_mode
    FROM pg_temp.mapping_call_keys k
    LEFT JOIN held h
      ON (h.definition_id, h.owner_key, h.capability_id, h.technique_key, h.function_key) = (k.definition_id, k.owner_key, k.capability_id, k.technique_key, k.function_key)
    LEFT JOIN desired d
      ON (d.definition_id, d.owner_key, d.capability_id, d.technique_key, d.function_key) = (k.definition_id, k.owner_key, k.capability_id, k.technique_key, k.function_key)
  ),
  fell AS (
    DELETE FROM public.finding_definition_mappings m
    USING paired p
    WHERE m.id = p.held_id AND p.desired_owner_key IS NULL
    RETURNING m.tenant_id, m.definition_id, m.capability_id, m.technique_external_id, m.function, m.procedure_id, m.technique_role, m.origin, m.rule_id, m.rule_name, m.source
  ),
  kept AS (
    UPDATE public.finding_definition_mappings m
    SET measures = p.measures, reach = p.reach, rule_name = p.rule_name, rule_mode = p.rule_mode,
      last_asserted_at = CASE WHEN (p.held_measures, p.held_reach) IS DISTINCT FROM (p.measures, p.reach) THEN now() ELSE m.last_asserted_at END
    FROM paired p
    WHERE m.id = p.held_id AND p.desired_owner_key IS NOT NULL
      AND (p.held_measures, p.held_reach, p.held_rule_name, p.held_rule_mode) IS DISTINCT FROM (p.measures, p.reach, p.rule_name, p.rule_mode)
    RETURNING m.id
  ),
  added AS (
    INSERT INTO public.finding_definition_mappings AS m (id, tenant_id, definition_id, capability_id, technique_external_id, function, procedure_id, technique_role, measures, reach, origin, rule_id, rule_name, rule_mode, source)
    SELECT gen_random_uuid(), p.tenant_id, p.definition_id, p.capability_id, p.technique_external_id, p.function, p.procedure_id, p.technique_role, p.measures, p.reach,
      CASE WHEN p.rule_id IS NULL THEN 'source' ELSE 'rule' END, p.rule_id, p.rule_name, p.rule_mode, p.source
    FROM paired p
    WHERE p.held_id IS NULL AND p.desired_owner_key IS NOT NULL
    ORDER BY p.definition_id, p.capability_id, p.technique_key, p.function_key, p.rule_id NULLS FIRST, p.source NULLS FIRST
    ON CONFLICT DO NOTHING
    RETURNING m.tenant_id, m.definition_id, m.capability_id, m.technique_external_id, m.function, m.procedure_id, m.technique_role, m.origin, m.rule_id, m.rule_name, m.source
  ),
  moved AS (
    SELECT a.*, 'added' AS change FROM added a
    UNION ALL
    SELECT f.*, 'fell' AS change FROM fell f
  ),
  -- Whether the value stood after each step, from what the definition's other observations carry.
  steps AS (
    SELECT k.definition_id, k.owner_key, k.capability_id, k.technique_key, k.function_key,
      CASE
        WHEN (k.before_total - k.c0 + k.c5 > 0) <> (k.before_total - k.c0 + k.c4 > 0) THEN 5
        WHEN (k.before_total - k.c0 + k.c4 > 0) <> (k.before_total - k.c0 + k.c3 > 0) THEN 4
        WHEN (k.before_total - k.c0 + k.c3 > 0) <> (k.before_total - k.c0 + k.c2 > 0) THEN 3
        WHEN (k.before_total - k.c0 + k.c2 > 0) <> (k.before_total - k.c0 + k.c1 > 0) THEN 2
        WHEN (k.before_total - k.c0 + k.c1 > 0) <> (k.before_total > 0) THEN 1
        ELSE 5
      END AS stage
    FROM pg_temp.mapping_call_keys k
  )
  INSERT INTO public.finding_definition_mapping_changes (id, tenant_id, definition_id, capability_id, technique_external_id, procedure_id, technique_role, change, cause, origin, rule_id, rule_name, source)
  SELECT gen_random_uuid(), c.tenant_id, c.definition_id, c.capability_id, c.technique_external_id, c.procedure_id, c.technique_role, c.change,
    CASE
      WHEN st.stage IN (1, 4) THEN CASE
        WHEN c.origin = 'source' AND c.change = 'added' THEN 'rule_no_longer_applies'
        WHEN c.origin = 'source' THEN 'rule_replaces_sources'
        WHEN c.change = 'added' THEN 'rule_applied'
        ELSE 'rule_no_longer_applies'
      END
      WHEN st.stage = 3 THEN CASE
        WHEN c.change = 'fell' THEN 'source_closed'
        WHEN c.origin = 'source' THEN 'source_asserted'
        ELSE 'rule_applied'
      END
      ELSE CASE
        WHEN c.origin = 'source' AND c.change = 'added' THEN 'source_asserted'
        WHEN c.change = 'fell' THEN 'source_changed'
        WHEN c.origin = 'source' THEN 'source_asserted'
        ELSE 'rule_applied'
      END
    END,
    c.origin, c.rule_id, c.rule_name, c.source
  FROM moved c
  JOIN steps st
    ON (st.definition_id, st.owner_key, st.capability_id, st.technique_key, st.function_key)
      = (c.definition_id, coalesce(c.rule_id::text, c.source), c.capability_id, concat_ws('|', coalesce(c.technique_external_id, ''), coalesce(c.procedure_id, ''), coalesce(c.technique_role, '')), coalesce(c.function, ''));

  UPDATE pg_temp.mapping_call_guard SET open = false;
  RETURN NULL;
END
$function$;
