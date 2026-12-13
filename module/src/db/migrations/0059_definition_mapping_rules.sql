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
-- The one writer of `finding_definition_mappings`: on every write of a rule, of a rule's techniques or
-- of a new definition, it makes the values the enabled rules assert on what the write touched,
-- logging each value added or fallen. `app.mapping_cause`, set for the transaction, names the cause
-- where the operation alone does not.
CREATE FUNCTION public.apply_mapping_rules()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_tenant uuid;
  v_definition uuid;
  v_rule uuid;
  v_deleted uuid;
  v_cause text := nullif(current_setting('app.mapping_cause', true), '');
BEGIN
  IF TG_TABLE_NAME = 'finding_definitions' THEN
    v_tenant := NEW.tenant_id;
    v_definition := NEW.id;
    v_cause := coalesce(v_cause, 'definition_filed');
    IF NOT EXISTS (
      SELECT 1 FROM public.measurement_rules r
      WHERE r.tenant_id = NEW.tenant_id AND r.kind = NEW.kind AND r.namespace = NEW.namespace AND r.enabled
    ) THEN
      RETURN NULL;
    END IF;
  ELSIF TG_TABLE_NAME = 'measurement_rules' AND TG_OP = 'DELETE' THEN
    v_tenant := OLD.tenant_id;
    v_rule := OLD.id;
    v_deleted := OLD.id;
    v_cause := coalesce(v_cause, 'rule_deleted');
  ELSIF TG_TABLE_NAME = 'measurement_rules' THEN
    v_tenant := NEW.tenant_id;
    v_rule := NEW.id;
    v_cause := coalesce(v_cause, CASE
      WHEN TG_OP = 'INSERT' THEN 'rule_created'
      WHEN OLD.kind IS NULL THEN 'carried_over'
      WHEN OLD.enabled AND NOT NEW.enabled THEN 'rule_disabled'
      WHEN NEW.enabled AND NOT OLD.enabled THEN 'rule_enabled'
      ELSE 'rule_edited'
    END);
  ELSIF TG_OP = 'DELETE' THEN
    v_tenant := OLD.tenant_id;
    v_rule := OLD.rule_id;
    v_cause := coalesce(v_cause, 'rule_edited');
  ELSE
    v_tenant := NEW.tenant_id;
    v_rule := NEW.rule_id;
    v_cause := coalesce(v_cause, 'rule_edited');
  END IF;

  -- A tenant being deleted takes its mappings with it.
  IF NOT EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = v_tenant) THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  WITH desired AS (
    SELECT d.id AS definition_id, r.id AS rule_id, r.capability_id, t.technique_external_id, t.function,
      r.measures AND t.technique_external_id IS NULL AS measures,
      CASE WHEN r.measures AND t.technique_external_id IS NULL THEN r.reach END AS reach
    FROM public.measurement_rules r
    JOIN public.finding_definitions d ON d.tenant_id = r.tenant_id AND d.kind = r.kind AND d.namespace = r.namespace
    CROSS JOIN LATERAL (
      SELECT NULL::text AS technique_external_id, NULL::text AS function
      UNION ALL
      SELECT mt.technique_external_id, mt.function FROM public.measurement_rule_techniques mt WHERE mt.rule_id = r.id AND mt.tenant_id = r.tenant_id
    ) t
    WHERE r.tenant_id = v_tenant AND r.enabled AND r.id IS DISTINCT FROM v_deleted
      AND (v_definition IS NULL OR d.id = v_definition)
      AND (v_rule IS NULL OR r.id = v_rule)
      AND (r.code_pattern IS NULL OR lower(d.identifier) LIKE public.mapping_rule_like(r.code_pattern) ESCAPE '\')
      AND (r.tests_family IS NULL OR d.tests_family = r.tests_family)
      AND (r.tests_function IS NULL OR d.tests_function = r.tests_function)
  ),
  held AS (
    SELECT m.id, m.definition_id, m.rule_id, m.capability_id, m.technique_external_id, m.function
    FROM public.finding_definition_mappings m
    WHERE m.tenant_id = v_tenant AND m.origin = 'rule'
      AND (v_definition IS NULL OR m.definition_id = v_definition)
      AND (v_rule IS NULL OR m.rule_id = v_rule)
  ),
  fell AS (
    DELETE FROM public.finding_definition_mappings m
    USING held h
    WHERE m.id = h.id AND NOT EXISTS (
      SELECT 1 FROM desired x
      WHERE x.definition_id = h.definition_id AND x.rule_id = h.rule_id AND x.capability_id = h.capability_id
        AND x.technique_external_id IS NOT DISTINCT FROM h.technique_external_id AND x.function IS NOT DISTINCT FROM h.function
    )
    RETURNING m.definition_id, m.capability_id, m.technique_external_id, m.rule_id
  ),
  kept AS (
    UPDATE public.finding_definition_mappings m
    SET measures = x.measures, reach = x.reach, last_asserted_at = now()
    FROM held h
    JOIN desired x ON x.definition_id = h.definition_id AND x.rule_id = h.rule_id AND x.capability_id = h.capability_id
      AND x.technique_external_id IS NOT DISTINCT FROM h.technique_external_id AND x.function IS NOT DISTINCT FROM h.function
    WHERE m.id = h.id AND (m.measures IS DISTINCT FROM x.measures OR m.reach IS DISTINCT FROM x.reach)
    RETURNING m.id
  ),
  added AS (
    INSERT INTO public.finding_definition_mappings AS m (id, tenant_id, definition_id, capability_id, technique_external_id, function, measures, reach, origin, rule_id)
    SELECT gen_random_uuid(), v_tenant, x.definition_id, x.capability_id, x.technique_external_id, x.function, x.measures, x.reach, 'rule', x.rule_id
    FROM desired x
    WHERE NOT EXISTS (
      SELECT 1 FROM held h
      WHERE x.definition_id = h.definition_id AND x.rule_id = h.rule_id AND x.capability_id = h.capability_id
        AND x.technique_external_id IS NOT DISTINCT FROM h.technique_external_id AND x.function IS NOT DISTINCT FROM h.function
    )
    ON CONFLICT DO NOTHING
    RETURNING m.definition_id, m.capability_id, m.technique_external_id, m.rule_id
  )
  INSERT INTO public.finding_definition_mapping_changes (id, tenant_id, definition_id, capability_id, technique_external_id, change, cause, origin, rule_id, rule_name)
  SELECT gen_random_uuid(), v_tenant, c.definition_id, c.capability_id, c.technique_external_id, c.change, v_cause, 'rule', c.rule_id, r.name
  FROM (
    SELECT a.*, 'added' AS change FROM added a
    UNION ALL
    SELECT f.*, 'fell' AS change FROM fell f
  ) c
  JOIN public.finding_definitions d ON d.id = c.definition_id
  LEFT JOIN public.measurement_rules r ON r.id = c.rule_id AND r.tenant_id = v_tenant;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$function$;--> statement-breakpoint
CREATE TRIGGER finding_definitions_apply_mapping_rules
  AFTER INSERT ON finding_definitions
  FOR EACH ROW EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
CREATE TRIGGER measurement_rules_apply_mapping_rules
  AFTER INSERT OR UPDATE OF enabled, capability_id, kind, namespace, code_pattern, tests_family, tests_function, measures, reach ON measurement_rules
  FOR EACH ROW EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
-- Before the delete, so the values the rule asserted fall, logged, while the rule still names them.
CREATE TRIGGER measurement_rules_delete_mapping_rules
  BEFORE DELETE ON measurement_rules
  FOR EACH ROW EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
CREATE TRIGGER measurement_rule_techniques_apply_mapping_rules
  AFTER INSERT OR UPDATE OR DELETE ON measurement_rule_techniques
  FOR EACH ROW EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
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
  AFTER INSERT OR UPDATE OR DELETE ON finding_definition_mappings
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER finding_definition_mapping_removals_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON finding_definition_mapping_removals
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER finding_definition_mapping_changes_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON finding_definition_mapping_changes
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
