CREATE TABLE "finding_definition_mapping_changes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"definition_id" uuid NOT NULL,
	"capability_id" uuid NOT NULL,
	"technique_external_id" text,
	"change" text NOT NULL,
	"cause" text NOT NULL,
	"origin" text,
	"rule_id" uuid,
	"rule_name" text,
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finding_definition_mapping_changes_change_ck" CHECK ("finding_definition_mapping_changes"."change" IN ('added', 'removed', 'restored', 'fell')),
	CONSTRAINT "finding_definition_mapping_changes_cause_ck" CHECK ("finding_definition_mapping_changes"."cause" IN ('carried_over', 'definition_filed', 'rule_created', 'rule_edited', 'rule_enabled', 'rule_disabled', 'rule_deleted', 'removed_by_user', 'restored_by_user')),
	CONSTRAINT "finding_definition_mapping_changes_origin_ck" CHECK ("finding_definition_mapping_changes"."origin" IN ('rule'))
);
--> statement-breakpoint
CREATE TABLE "finding_definition_mapping_removals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"definition_id" uuid NOT NULL,
	"capability_id" uuid NOT NULL,
	"technique_external_id" text,
	"removed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finding_definition_mapping_removals_value_uq" UNIQUE NULLS NOT DISTINCT("definition_id","capability_id","technique_external_id")
);
--> statement-breakpoint
CREATE TABLE "finding_definition_mappings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"definition_id" uuid NOT NULL,
	"capability_id" uuid NOT NULL,
	"technique_external_id" text,
	"function" text,
	"measures" boolean DEFAULT false NOT NULL,
	"reach" double precision,
	"origin" text NOT NULL,
	"rule_id" uuid,
	"last_asserted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finding_definition_mappings_value_uq" UNIQUE NULLS NOT DISTINCT("definition_id","capability_id","technique_external_id","function","origin","rule_id"),
	CONSTRAINT "finding_definition_mappings_origin_ck" CHECK ("finding_definition_mappings"."origin" IN ('rule')),
	CONSTRAINT "finding_definition_mappings_function_ck" CHECK ("finding_definition_mappings"."function" IN ('prevent', 'detect', 'renders_unusable')),
	CONSTRAINT "finding_definition_mappings_rule_ck" CHECK (("finding_definition_mappings"."origin" = 'rule') = ("finding_definition_mappings"."rule_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_type_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_condition_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "kind" text;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "namespace" text;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "code_pattern" text;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "tests_family" text;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "tests_function" text;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "measures" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "reach" double precision;--> statement-breakpoint
CREATE FUNCTION public.mapping_rule_like(pattern text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT replace(replace(replace(replace(replace(lower(pattern), '\', '\\'), '%', '\%'), '_', '\_'), '*', '%'), '?', '_')
$function$;--> statement-breakpoint
-- Repeats `notify_data_changed_tenant()` once per statement and tenant, for the tables a recompute
-- writes by the thousand. An update that changes no row rings nothing.
CREATE FUNCTION public.notify_data_changed_tenant_statement()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_notify('data_changed', json_build_object(
      'tenantId',    t.tenant_id,
      'table',       TG_TABLE_NAME,
      'op',          TG_OP,
      'origin',      nullif(current_setting('app.job_kind', true), ''),
      'interactive', nullif(current_setting('app.job_interactive', true), '')::boolean
    )::text)
    FROM (SELECT DISTINCT tenant_id FROM new_rows) t;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM pg_notify('data_changed', json_build_object(
      'tenantId',    t.tenant_id,
      'table',       TG_TABLE_NAME,
      'op',          TG_OP,
      'origin',      nullif(current_setting('app.job_kind', true), ''),
      'interactive', nullif(current_setting('app.job_interactive', true), '')::boolean
    )::text)
    FROM (SELECT DISTINCT tenant_id FROM old_rows) t;
  ELSE
    PERFORM pg_notify('data_changed', json_build_object(
      'tenantId',    t.tenant_id,
      'table',       TG_TABLE_NAME,
      'op',          TG_OP,
      'origin',      nullif(current_setting('app.job_kind', true), ''),
      'interactive', nullif(current_setting('app.job_interactive', true), '')::boolean
    )::text)
    FROM (SELECT DISTINCT c.tenant_id FROM (SELECT * FROM new_rows EXCEPT SELECT * FROM old_rows) c) t;
  END IF;
  RETURN NULL;
END
$function$;--> statement-breakpoint
-- The one writer of `finding_definition_mappings`. Each statement writing rules, rule techniques or
-- findings filing new definitions recomputes, in one pass, the values the enabled rules assert on
-- what it touched, writing and logging only the values that change. `app.mapping_cause`, set for the
-- transaction, names the cause where the operation alone does not.
CREATE FUNCTION public.apply_mapping_rules()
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
    WHERE (n.enabled, n.capability_id, n.kind, n.namespace, n.code_pattern, n.tests_family, n.tests_function, n.measures, n.reach)
      IS DISTINCT FROM (o.enabled, o.capability_id, o.kind, o.namespace, o.code_pattern, o.tests_family, o.tests_function, o.measures, o.reach);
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
      WHERE r.tenant_id = n.tenant_id AND r.kind = n.kind AND r.namespace = n.namespace AND r.enabled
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
        WHERE r.tenant_id = d.tenant_id AND r.kind = d.kind AND r.namespace = d.namespace AND r.enabled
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
        JOIN public.finding_definitions d ON d.tenant_id = r.tenant_id AND d.kind = r.kind AND d.namespace = r.namespace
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
CREATE TRIGGER finding_definitions_apply_mapping_rules
  AFTER INSERT ON finding_definitions
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
CREATE TRIGGER asset_evidence_apply_mapping_rules
  AFTER INSERT ON asset_evidence
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
CREATE TRIGGER measurement_rules_apply_mapping_rules
  AFTER INSERT ON measurement_rules
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
CREATE TRIGGER measurement_rules_reapply_mapping_rules
  AFTER UPDATE ON measurement_rules
  REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
-- Before the delete, so the values the rule asserted fall, logged, while the rule still names them.
CREATE TRIGGER measurement_rules_delete_mapping_rules
  BEFORE DELETE ON measurement_rules
  FOR EACH ROW EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
CREATE TRIGGER measurement_rule_techniques_apply_mapping_rules
  AFTER INSERT ON measurement_rule_techniques
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
CREATE TRIGGER measurement_rule_techniques_reapply_mapping_rules
  AFTER UPDATE ON measurement_rule_techniques
  REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
CREATE TRIGGER measurement_rule_techniques_unapply_mapping_rules
  AFTER DELETE ON measurement_rule_techniques
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
SELECT set_config('app.mapping_cause', 'carried_over', true);--> statement-breakpoint
-- Each rule targets the definitions its check and kind file, as `finding_definition_of` files them: a
-- kind no definition is filed under keeps its name as a code no definition carries.
UPDATE "measurement_rules" SET
  "kind" = CASE WHEN "misconfiguration_check" = 'tls-pqc' THEN 'expectation' ELSE 'misconfiguration' END,
  "namespace" = CASE "misconfiguration_check" WHEN 'tls-pqc' THEN 'tls-pqc' WHEN 'openaev-weakness' THEN 'openaev' ELSE 'xtm-one' END,
  "code_pattern" = CASE
    WHEN "misconfiguration_check" = 'tls-pqc' THEN CASE "misconfiguration_kind"
      WHEN 'no_hybrid_key_exchange' THEN 'hybrid_key_exchange'
      WHEN 'legacy_protocol' THEN 'legacy_protocol_refused'
      WHEN 'no_tls13' THEN 'tls13_supported'
      WHEN 'ca_on_p256' THEN 'ca_off_p256'
      WHEN 'key_below_transition_floor' THEN 'key_above_transition_floor'
      WHEN 'weak_certificate' THEN 'certificate_not_weak'
      ELSE "misconfiguration_kind"
    END
    WHEN ("misconfiguration_check", "misconfiguration_kind") IN (('openaev-weakness', 'openaev_weakness'), ('xtm-one-weakness', 'xtm_one_weakness')) THEN NULL
    ELSE "misconfiguration_kind"
  END
WHERE "type" = 'misconfiguration';--> statement-breakpoint
SELECT set_config('app.mapping_cause', '', true);--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_changes" ADD CONSTRAINT "finding_definition_mapping_changes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_changes" ADD CONSTRAINT "finding_definition_mapping_changes_capability_id_control_capabilities_id_fk" FOREIGN KEY ("capability_id") REFERENCES "public"."control_capabilities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_changes" ADD CONSTRAINT "finding_definition_mapping_changes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_changes" ADD CONSTRAINT "finding_definition_mapping_changes_definition_fk" FOREIGN KEY ("definition_id","tenant_id") REFERENCES "public"."finding_definitions"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_removals" ADD CONSTRAINT "finding_definition_mapping_removals_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_removals" ADD CONSTRAINT "finding_definition_mapping_removals_capability_id_control_capabilities_id_fk" FOREIGN KEY ("capability_id") REFERENCES "public"."control_capabilities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_removals" ADD CONSTRAINT "finding_definition_mapping_removals_removed_by_users_id_fk" FOREIGN KEY ("removed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_removals" ADD CONSTRAINT "finding_definition_mapping_removals_definition_fk" FOREIGN KEY ("definition_id","tenant_id") REFERENCES "public"."finding_definitions"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD CONSTRAINT "finding_definition_mappings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD CONSTRAINT "finding_definition_mappings_capability_id_control_capabilities_id_fk" FOREIGN KEY ("capability_id") REFERENCES "public"."control_capabilities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD CONSTRAINT "finding_definition_mappings_definition_fk" FOREIGN KEY ("definition_id","tenant_id") REFERENCES "public"."finding_definitions"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD CONSTRAINT "finding_definition_mappings_rule_fk" FOREIGN KEY ("rule_id","tenant_id") REFERENCES "public"."measurement_rules"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "finding_definition_mapping_changes_definition_idx" ON "finding_definition_mapping_changes" USING btree ("tenant_id","definition_id","created_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "finding_definition_mapping_changes_capability_idx" ON "finding_definition_mapping_changes" USING btree ("capability_id");--> statement-breakpoint
CREATE INDEX "finding_definition_mapping_changes_user_idx" ON "finding_definition_mapping_changes" USING btree ("user_id") WHERE "finding_definition_mapping_changes"."user_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "finding_definition_mapping_removals_tenant_definition_idx" ON "finding_definition_mapping_removals" USING btree ("tenant_id","definition_id");--> statement-breakpoint
CREATE INDEX "finding_definition_mapping_removals_capability_idx" ON "finding_definition_mapping_removals" USING btree ("capability_id");--> statement-breakpoint
CREATE INDEX "finding_definition_mapping_removals_removed_by_idx" ON "finding_definition_mapping_removals" USING btree ("removed_by") WHERE "finding_definition_mapping_removals"."removed_by" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "finding_definition_mappings_tenant_definition_idx" ON "finding_definition_mappings" USING btree ("tenant_id","definition_id");--> statement-breakpoint
CREATE INDEX "finding_definition_mappings_rule_idx" ON "finding_definition_mappings" USING btree ("rule_id") WHERE "finding_definition_mappings"."rule_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "finding_definition_mappings_capability_idx" ON "finding_definition_mappings" USING btree ("capability_id");--> statement-breakpoint
CREATE INDEX "measurement_rules_definition_idx" ON "measurement_rules" USING btree ("tenant_id","kind","namespace");--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_kind_ck" CHECK ("measurement_rules"."kind" IN ('vulnerability', 'misconfiguration', 'expectation'));--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_tests_function_ck" CHECK ("measurement_rules"."tests_function" IN ('prevent', 'detect'));--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_code_pattern_ck" CHECK (char_length("measurement_rules"."code_pattern") BETWEEN 1 AND 200);--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_tests_ck" CHECK ("measurement_rules"."kind" = 'expectation' OR ("measurement_rules"."tests_family" IS NULL AND "measurement_rules"."tests_function" IS NULL));--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_reach_ck" CHECK (CASE WHEN "measurement_rules"."measures" THEN coalesce("measurement_rules"."reach" BETWEEN 0 AND 1, false) ELSE "measurement_rules"."reach" IS NULL END);--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_type_ck" CHECK ("measurement_rules"."type" IN ('misconfiguration', 'mapping'));--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_condition_ck" CHECK ("measurement_rules"."kind" IS NOT NULL AND "measurement_rules"."namespace" IS NOT NULL
    AND num_nonnulls("measurement_rules"."misconfiguration_check", "measurement_rules"."misconfiguration_kind") = CASE "measurement_rules"."type" WHEN 'misconfiguration' THEN 2 ELSE 0 END);--> statement-breakpoint
CREATE TRIGGER finding_definition_mappings_notify_data_changed
  AFTER INSERT ON finding_definition_mappings
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION notify_data_changed_tenant_statement();--> statement-breakpoint
CREATE TRIGGER finding_definition_mappings_notify_data_changed_update
  AFTER UPDATE ON finding_definition_mappings
  REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION notify_data_changed_tenant_statement();--> statement-breakpoint
CREATE TRIGGER finding_definition_mappings_notify_data_changed_delete
  AFTER DELETE ON finding_definition_mappings
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION notify_data_changed_tenant_statement();--> statement-breakpoint
CREATE TRIGGER finding_definition_mapping_removals_notify_data_changed
  AFTER INSERT ON finding_definition_mapping_removals
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION notify_data_changed_tenant_statement();--> statement-breakpoint
CREATE TRIGGER finding_definition_mapping_removals_notify_data_changed_update
  AFTER UPDATE ON finding_definition_mapping_removals
  REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION notify_data_changed_tenant_statement();--> statement-breakpoint
CREATE TRIGGER finding_definition_mapping_removals_notify_data_changed_delete
  AFTER DELETE ON finding_definition_mapping_removals
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION notify_data_changed_tenant_statement();--> statement-breakpoint
CREATE TRIGGER finding_definition_mapping_changes_notify_data_changed
  AFTER INSERT ON finding_definition_mapping_changes
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION notify_data_changed_tenant_statement();--> statement-breakpoint
CREATE TRIGGER finding_definition_mapping_changes_notify_data_changed_update
  AFTER UPDATE ON finding_definition_mapping_changes
  REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION notify_data_changed_tenant_statement();--> statement-breakpoint
CREATE TRIGGER finding_definition_mapping_changes_notify_data_changed_delete
  AFTER DELETE ON finding_definition_mapping_changes
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION notify_data_changed_tenant_statement();
