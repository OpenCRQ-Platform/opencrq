CREATE TABLE "asset_evidence_source_effects" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"asset_evidence_source_id" uuid NOT NULL,
	"capability_id" uuid NOT NULL,
	"technique_external_id" text,
	"function" text,
	"measures" boolean DEFAULT false NOT NULL,
	"reach" double precision,
	CONSTRAINT "asset_evidence_source_effects_value_uq" UNIQUE NULLS NOT DISTINCT("asset_evidence_source_id","capability_id","technique_external_id","function"),
	CONSTRAINT "asset_evidence_source_effects_function_ck" CHECK ("asset_evidence_source_effects"."function" IN ('prevent', 'detect', 'renders_unusable')),
	CONSTRAINT "asset_evidence_source_effects_technique_ck" CHECK (("asset_evidence_source_effects"."technique_external_id" IS NULL) = ("asset_evidence_source_effects"."function" IS NULL)),
	CONSTRAINT "asset_evidence_source_effects_reach_ck" CHECK (CASE WHEN "asset_evidence_source_effects"."measures" THEN "asset_evidence_source_effects"."technique_external_id" IS NULL AND coalesce("asset_evidence_source_effects"."reach" BETWEEN 0 AND 1, false) ELSE "asset_evidence_source_effects"."reach" IS NULL END)
);
--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" DROP CONSTRAINT "finding_definition_mappings_value_uq";--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_changes" DROP CONSTRAINT "finding_definition_mapping_changes_cause_ck";--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_changes" DROP CONSTRAINT "finding_definition_mapping_changes_origin_ck";--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" DROP CONSTRAINT "finding_definition_mappings_origin_ck";--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_changes" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_source_effects" ADD CONSTRAINT "asset_evidence_source_effects_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_evidence_source_effects" ADD CONSTRAINT "asset_evidence_source_effects_capability_id_control_capabilities_id_fk" FOREIGN KEY ("capability_id") REFERENCES "public"."control_capabilities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_evidence_source_effects" ADD CONSTRAINT "asset_evidence_source_effects_source_fk" FOREIGN KEY ("asset_evidence_source_id","tenant_id") REFERENCES "public"."asset_evidence_sources"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_evidence_source_effects_capability_idx" ON "asset_evidence_source_effects" USING btree ("capability_id");--> statement-breakpoint
CREATE INDEX "asset_evidence_source_effects_tenant_idx" ON "asset_evidence_source_effects" USING btree ("tenant_id");--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD CONSTRAINT "finding_definition_mappings_value_uq" UNIQUE NULLS NOT DISTINCT("definition_id","capability_id","technique_external_id","function","origin","rule_id","source");--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_changes" ADD CONSTRAINT "finding_definition_mapping_changes_source_ck" CHECK (("finding_definition_mapping_changes"."origin" = 'source') = ("finding_definition_mapping_changes"."source" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_changes" ADD CONSTRAINT "finding_definition_mapping_changes_cause_ck" CHECK ("finding_definition_mapping_changes"."cause" IN ('carried_over', 'definition_filed', 'rule_created', 'rule_edited', 'rule_enabled', 'rule_disabled', 'rule_deleted', 'removed_by_user', 'restored_by_user', 'source_asserted', 'source_closed', 'source_changed'));--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_changes" ADD CONSTRAINT "finding_definition_mapping_changes_origin_ck" CHECK ("finding_definition_mapping_changes"."origin" IN ('rule', 'source'));--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD CONSTRAINT "finding_definition_mappings_source_ck" CHECK (("finding_definition_mappings"."origin" = 'source') = ("finding_definition_mappings"."source" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD CONSTRAINT "finding_definition_mappings_origin_ck" CHECK ("finding_definition_mappings"."origin" IN ('rule', 'source'));--> statement-breakpoint
CREATE TRIGGER asset_evidence_source_effects_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON asset_evidence_source_effects
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
-- The one writer of `finding_definition_mappings`. Each statement writing rules, rule techniques or
-- findings filing new definitions recomputes, in one pass, the values the enabled rules assert on
-- what it touched; each statement writing an observation's effects, opening or closing an observation
-- that carries some, or deleting one, recomputes the values the sources assert on its definitions. Only
-- the values that change are written and logged. `app.mapping_cause`, set for the transaction, names the
-- cause where the operation alone does not, and recomputes every rule an update touches, changed or not.
CREATE OR REPLACE FUNCTION public.apply_mapping_rules()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_setting text := nullif(current_setting('app.mapping_cause', true), '');
  v_by_definition boolean := false;
  v_origin text := 'rule';
  v_ids uuid[];
  v_causes text[];
  v_added_cause text;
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
  ELSIF TG_TABLE_NAME = 'asset_evidence_source_effects' THEN
    -- A deleted observation takes its effects along unseen here: its own delete recomputes.
    v_by_definition := true;
    v_origin := 'source';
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
    v_causes := array_fill(coalesce(v_setting, 'source_changed'), ARRAY[coalesce(cardinality(v_ids), 0)]);
  ELSIF TG_TABLE_NAME = 'asset_evidence_sources' THEN
    v_by_definition := true;
    v_origin := 'source';
    IF TG_OP = 'UPDATE' THEN
      -- Every sync updates its observations: a tenant holding no effects pays no join.
      IF NOT EXISTS (
        SELECT 1 FROM public.asset_evidence_source_effects fx
        WHERE fx.tenant_id IN (SELECT DISTINCT n.tenant_id FROM new_rows n)
      ) THEN
        RETURN NULL;
      END IF;
      -- The opened or closed observations first: a re-report rarely changes one.
      WITH flipped AS MATERIALIZED (
        SELECT n.id, n.tenant_id, n.asset_evidence_id
        FROM new_rows n
        JOIN old_rows o ON o.id = n.id
        WHERE (n.status = 'open') <> (o.status = 'open')
      )
      SELECT array_agg(DISTINCT e.definition_id) INTO v_ids
      FROM flipped f
      JOIN public.asset_evidence e ON e.id = f.asset_evidence_id AND e.tenant_id = f.tenant_id
      WHERE EXISTS (SELECT 1 FROM public.asset_evidence_source_effects fx WHERE fx.asset_evidence_source_id = f.id);
    ELSE
      SELECT array_agg(DISTINCT e.definition_id) INTO v_ids
      FROM old_rows o
      JOIN public.asset_evidence e ON e.id = o.asset_evidence_id AND e.tenant_id = o.tenant_id
      WHERE EXISTS (
        SELECT 1 FROM public.finding_definition_mappings m
        WHERE m.tenant_id = e.tenant_id AND m.definition_id = e.definition_id AND m.origin = 'source'
      );
    END IF;
    v_causes := array_fill(coalesce(v_setting, 'source_closed'), ARRAY[coalesce(cardinality(v_ids), 0)]);
  ELSIF TG_TABLE_NAME = 'asset_evidence' AND TG_OP = 'DELETE' THEN
    v_by_definition := true;
    v_origin := 'source';
    SELECT array_agg(DISTINCT o.definition_id) INTO v_ids
    FROM old_rows o
    WHERE EXISTS (
      SELECT 1 FROM public.finding_definition_mappings m
      WHERE m.tenant_id = o.tenant_id AND m.definition_id = o.definition_id AND m.origin = 'source'
    );
    v_causes := array_fill(coalesce(v_setting, 'source_closed'), ARRAY[coalesce(cardinality(v_ids), 0)]);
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
  IF v_origin = 'source' THEN
    v_added_cause := coalesce(v_setting, 'source_asserted');
  END IF;

  -- `$5` is the cause of an added value where it differs from the cause of a fallen one, `$2`.
  FOR v_cause, v_scope IN SELECT u.cause, array_agg(u.id) FROM unnest(v_ids, v_causes) AS u(id, cause) GROUP BY u.cause LOOP
    -- The held values are locked, and the new ones inserted, in one order, so a sync and a rule edit
    -- on the same definitions wait on each other instead of deadlocking.
    EXECUTE format($sql$
      SELECT 1 FROM public.finding_definition_mappings m
      WHERE %1$s = ANY($1) AND m.origin = $2
      ORDER BY m.definition_id, m.capability_id, m.technique_external_id NULLS FIRST, m.function NULLS FIRST, m.rule_id NULLS FIRST, m.source NULLS FIRST
      FOR UPDATE
    $sql$, CASE WHEN v_by_definition THEN 'm.definition_id' ELSE 'm.rule_id' END)
    USING v_scope, v_origin;
    EXECUTE format($sql$
      WITH desired AS (
        SELECT r.tenant_id, d.id AS definition_id, r.id AS rule_id, NULL::text AS source, r.capability_id, t.technique_external_id, t.function,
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
        WHERE $4 = 'rule' AND %1$s = ANY($1) AND r.enabled AND r.id IS DISTINCT FROM $3
          AND (r.code_pattern IS NULL OR lower(d.identifier) LIKE public.mapping_rule_like(r.code_pattern) ESCAPE '\')
          AND (r.tests_family IS NULL OR d.tests_family = r.tests_family)
          AND (r.tests_function IS NULL OR d.tests_function = r.tests_function)
        UNION ALL
        -- A source asserts a value while one of its open observations on the definition carries it,
        -- through any of its connections; their reaches read as the lowest.
        SELECT s.tenant_id, e.definition_id, NULL::uuid, s.source, fx.capability_id, fx.technique_external_id, fx.function,
          coalesce(fx.technique_external_id, ''), coalesce(fx.function, ''),
          bool_or(fx.measures), min(fx.reach)
        FROM public.asset_evidence e
        JOIN public.tenants tn ON tn.id = e.tenant_id
        JOIN public.asset_evidence_sources s ON s.tenant_id = e.tenant_id AND s.asset_evidence_id = e.id
        JOIN public.asset_evidence_source_effects fx ON fx.asset_evidence_source_id = s.id AND fx.tenant_id = s.tenant_id
        WHERE $4 = 'source' AND e.definition_id = ANY($1) AND s.status = 'open'
        GROUP BY s.tenant_id, e.definition_id, s.source, fx.capability_id, fx.technique_external_id, fx.function
      ),
      held AS (
        SELECT m.id, m.definition_id, m.rule_id, m.source, m.capability_id, m.measures, m.reach,
          coalesce(m.technique_external_id, '') AS technique_key, coalesce(m.function, '') AS function_key
        FROM public.finding_definition_mappings m
        WHERE %2$s = ANY($1) AND m.origin = $4
          AND EXISTS (SELECT 1 FROM public.tenants tn WHERE tn.id = m.tenant_id)
      ),
      fell AS (
        DELETE FROM public.finding_definition_mappings m
        USING held h
        WHERE m.id = h.id AND NOT EXISTS (
          SELECT 1 FROM desired x
          WHERE (x.definition_id, coalesce(x.rule_id::text, x.source), x.capability_id, x.technique_key, x.function_key)
            = (h.definition_id, coalesce(h.rule_id::text, h.source), h.capability_id, h.technique_key, h.function_key)
        )
        RETURNING m.tenant_id, m.definition_id, m.capability_id, m.technique_external_id, m.rule_id, m.source
      ),
      kept AS (
        UPDATE public.finding_definition_mappings m
        SET measures = x.measures, reach = x.reach, last_asserted_at = now()
        FROM held h
        JOIN desired x ON (x.definition_id, coalesce(x.rule_id::text, x.source), x.capability_id, x.technique_key, x.function_key)
          = (h.definition_id, coalesce(h.rule_id::text, h.source), h.capability_id, h.technique_key, h.function_key)
        WHERE m.id = h.id AND (h.measures, h.reach) IS DISTINCT FROM (x.measures, x.reach)
        RETURNING m.id
      ),
      added AS (
        INSERT INTO public.finding_definition_mappings AS m (id, tenant_id, definition_id, capability_id, technique_external_id, function, measures, reach, origin, rule_id, source)
        SELECT gen_random_uuid(), x.tenant_id, x.definition_id, x.capability_id, x.technique_external_id, x.function, x.measures, x.reach, $4, x.rule_id, x.source
        FROM desired x
        WHERE NOT EXISTS (
          SELECT 1 FROM held h
          WHERE (h.definition_id, coalesce(h.rule_id::text, h.source), h.capability_id, h.technique_key, h.function_key)
            = (x.definition_id, coalesce(x.rule_id::text, x.source), x.capability_id, x.technique_key, x.function_key)
        )
        ORDER BY x.definition_id, x.capability_id, x.technique_key, x.function_key, x.rule_id NULLS FIRST, x.source NULLS FIRST
        ON CONFLICT DO NOTHING
        RETURNING m.tenant_id, m.definition_id, m.capability_id, m.technique_external_id, m.rule_id, m.source
      )
      INSERT INTO public.finding_definition_mapping_changes (id, tenant_id, definition_id, capability_id, technique_external_id, change, cause, origin, rule_id, rule_name, source)
      SELECT gen_random_uuid(), c.tenant_id, c.definition_id, c.capability_id, c.technique_external_id, c.change,
        CASE c.change WHEN 'added' THEN $5 ELSE $2 END, $4, c.rule_id, r.name, c.source
      FROM (
        SELECT a.*, 'added' AS change FROM added a
        UNION ALL
        SELECT f.*, 'fell' AS change FROM fell f
      ) c
      LEFT JOIN public.measurement_rules r ON r.id = c.rule_id
    $sql$,
      CASE WHEN v_by_definition THEN 'd.id' ELSE 'r.id' END,
      CASE WHEN v_by_definition THEN 'm.definition_id' ELSE 'm.rule_id' END)
    USING v_scope, v_cause, v_deleted, v_origin, coalesce(v_added_cause, v_cause);
  END LOOP;

  RETURN CASE WHEN TG_LEVEL = 'ROW' THEN OLD END;
END
$function$;--> statement-breakpoint
CREATE TRIGGER asset_evidence_source_effects_apply_mapping_rules
  AFTER INSERT ON asset_evidence_source_effects
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
CREATE TRIGGER asset_evidence_source_effects_reapply_mapping_rules
  AFTER UPDATE ON asset_evidence_source_effects
  REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
CREATE TRIGGER asset_evidence_source_effects_unapply_mapping_rules
  AFTER DELETE ON asset_evidence_source_effects
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
-- Every update, since a trigger reading transition tables takes no column list: the function keeps
-- the observations that opened or closed.
CREATE TRIGGER asset_evidence_sources_reapply_mapping_rules
  AFTER UPDATE ON asset_evidence_sources
  REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
CREATE TRIGGER asset_evidence_sources_unapply_mapping_rules
  AFTER DELETE ON asset_evidence_sources
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
CREATE TRIGGER asset_evidence_unapply_mapping_rules
  AFTER DELETE ON asset_evidence
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION apply_mapping_rules();
