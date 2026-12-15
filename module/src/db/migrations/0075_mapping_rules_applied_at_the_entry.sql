CREATE TABLE "observation_rule_effects" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"asset_evidence_source_id" uuid NOT NULL,
	"rule_id" uuid NOT NULL,
	"rule_name" text NOT NULL,
	"rule_mode" text NOT NULL,
	"capability_id" uuid NOT NULL,
	"technique_external_id" text,
	"function" text,
	"measures" boolean DEFAULT false NOT NULL,
	"reach" double precision,
	CONSTRAINT "observation_rule_effects_value_uq" UNIQUE NULLS NOT DISTINCT("asset_evidence_source_id","rule_id","capability_id","technique_external_id","function"),
	CONSTRAINT "observation_rule_effects_mode_ck" CHECK ("observation_rule_effects"."rule_mode" IN ('add', 'replace')),
	CONSTRAINT "observation_rule_effects_function_ck" CHECK ("observation_rule_effects"."function" IN ('prevent', 'detect', 'renders_unusable')),
	CONSTRAINT "observation_rule_effects_technique_ck" CHECK (("observation_rule_effects"."technique_external_id" IS NULL) = ("observation_rule_effects"."function" IS NULL)),
	CONSTRAINT "observation_rule_effects_reach_ck" CHECK (CASE WHEN "observation_rule_effects"."measures" THEN "observation_rule_effects"."technique_external_id" IS NULL AND coalesce("observation_rule_effects"."reach" BETWEEN 0 AND 1, false) ELSE "observation_rule_effects"."reach" IS NULL END)
);
--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_changes" DROP CONSTRAINT "finding_definition_mapping_changes_cause_ck";--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" DROP CONSTRAINT "finding_definition_mappings_rule_fk";
--> statement-breakpoint
DROP INDEX "finding_definition_mappings_rule_idx";--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD COLUMN "rule_name" text;--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD COLUMN "rule_mode" text;--> statement-breakpoint
ALTER TABLE "observation_rule_effects" ADD CONSTRAINT "observation_rule_effects_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observation_rule_effects" ADD CONSTRAINT "observation_rule_effects_capability_id_control_capabilities_id_fk" FOREIGN KEY ("capability_id") REFERENCES "public"."control_capabilities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observation_rule_effects" ADD CONSTRAINT "observation_rule_effects_source_fk" FOREIGN KEY ("asset_evidence_source_id","tenant_id") REFERENCES "public"."asset_evidence_sources"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "observation_rule_effects_capability_idx" ON "observation_rule_effects" USING btree ("capability_id");--> statement-breakpoint
CREATE INDEX "observation_rule_effects_tenant_idx" ON "observation_rule_effects" USING btree ("tenant_id");--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_changes" ADD CONSTRAINT "finding_definition_mapping_changes_cause_ck" CHECK ("finding_definition_mapping_changes"."cause" IN ('carried_over', 'definition_filed', 'rule_created', 'rule_edited', 'rule_enabled', 'rule_disabled', 'rule_deleted', 'removed_by_user', 'restored_by_user', 'source_asserted', 'source_closed', 'source_changed', 'rule_replaces_sources', 'rule_applied', 'rule_no_longer_applies'));--> statement-breakpoint
-- A rule's value stands only while an observation carries it, and none carries one yet.
DO $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM "finding_definition_mappings" WHERE "origin" = 'rule';
  WITH fell AS (
    DELETE FROM "finding_definition_mappings" m WHERE m."origin" = 'rule'
    RETURNING m."tenant_id", m."definition_id", m."capability_id", m."technique_external_id", m."rule_id"
  )
  INSERT INTO "finding_definition_mapping_changes" ("id", "tenant_id", "definition_id", "capability_id", "technique_external_id", "change", "cause", "origin", "rule_id", "rule_name")
  SELECT gen_random_uuid(), f."tenant_id", f."definition_id", f."capability_id", f."technique_external_id", 'fell', 'carried_over', 'rule', f."rule_id", r."name"
  FROM (SELECT DISTINCT * FROM fell) f
  LEFT JOIN "measurement_rules" r ON r."id" = f."rule_id";
  RAISE NOTICE 'Removed % mapping values of origin rule', v_count;
END
$$;--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD CONSTRAINT "finding_definition_mappings_rule_name_ck" CHECK (("finding_definition_mappings"."origin" = 'rule') = ("finding_definition_mappings"."rule_name" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD CONSTRAINT "finding_definition_mappings_rule_mode_ck" CHECK (("finding_definition_mappings"."origin" = 'rule') = ("finding_definition_mappings"."rule_mode" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "finding_definition_mappings" ADD CONSTRAINT "finding_definition_mappings_mode_ck" CHECK ("finding_definition_mappings"."rule_mode" IN ('add', 'replace'));--> statement-breakpoint
CREATE TRIGGER observation_rule_effects_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON observation_rule_effects
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
DROP TRIGGER measurement_rules_apply_mapping_rules ON measurement_rules;--> statement-breakpoint
DROP TRIGGER measurement_rules_reapply_mapping_rules ON measurement_rules;--> statement-breakpoint
DROP TRIGGER measurement_rules_delete_mapping_rules ON measurement_rules;--> statement-breakpoint
DROP TRIGGER measurement_rule_techniques_apply_mapping_rules ON measurement_rule_techniques;--> statement-breakpoint
DROP TRIGGER measurement_rule_techniques_reapply_mapping_rules ON measurement_rule_techniques;--> statement-breakpoint
DROP TRIGGER measurement_rule_techniques_unapply_mapping_rules ON measurement_rule_techniques;--> statement-breakpoint
DROP TRIGGER finding_definitions_apply_mapping_rules ON finding_definitions;--> statement-breakpoint
DROP TRIGGER asset_evidence_apply_mapping_rules ON asset_evidence;--> statement-breakpoint
DROP TRIGGER asset_evidence_sources_apply_mapping_rules ON asset_evidence_sources;--> statement-breakpoint
-- The one writer of `finding_definition_mappings`: what the open observations of a definition carry,
-- the values their sources declared and the values the mapping rules added when their message entered.
-- An observation a `replace` rule entered on counts only for its rules' values. Each statement writing
-- what an observation carries, opening, closing or moving one, or deleting one, recomputes the
-- definitions it touches, and writes and logs only the values that change. A rule's own writes touch
-- none of it.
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

  -- The held values are locked, and the new ones inserted, in one order, so two passes on the same
  -- definitions wait on each other instead of deadlocking.
  PERFORM 1 FROM public.finding_definition_mappings m
  WHERE m.definition_id = ANY(v_ids)
  ORDER BY m.definition_id, m.capability_id, m.technique_external_id NULLS FIRST, m.function NULLS FIRST, m.rule_id NULLS FIRST, m.source NULLS FIRST
  FOR UPDATE;

  WITH desired AS (
    -- A source declares a value while one of its open observations on the definition carries it,
    -- through any of its connections, unless a `replace` rule entered on that observation; their
    -- reaches read as the lowest.
    SELECT s.tenant_id, e.definition_id, NULL::uuid AS rule_id, NULL::text AS rule_name, NULL::text AS rule_mode, s.source,
      fx.capability_id, fx.technique_external_id, fx.function,
      coalesce(fx.technique_external_id, '') AS technique_key, coalesce(fx.function, '') AS function_key,
      bool_or(fx.measures) AS measures, min(fx.reach) AS reach
    FROM public.asset_evidence e
    JOIN public.tenants tn ON tn.id = e.tenant_id
    JOIN public.asset_evidence_sources s ON s.tenant_id = e.tenant_id AND s.asset_evidence_id = e.id
    JOIN public.asset_evidence_source_effects fx ON fx.asset_evidence_source_id = s.id AND fx.tenant_id = s.tenant_id
    WHERE e.definition_id = ANY(v_ids) AND s.status = 'open'
      AND NOT EXISTS (
        SELECT 1 FROM public.observation_rule_effects rx
        WHERE rx.asset_evidence_source_id = s.id AND rx.tenant_id = s.tenant_id AND rx.rule_mode = 'replace'
      )
    GROUP BY s.tenant_id, e.definition_id, s.source, fx.capability_id, fx.technique_external_id, fx.function
    UNION ALL
    -- A rule's value stands while an open observation carries it, under the name and mode the rule had
    -- when the latest of them entered.
    SELECT s.tenant_id, e.definition_id, rx.rule_id, (array_agg(rx.rule_name ORDER BY s.last_reported_at DESC, rx.rule_name))[1],
      (array_agg(rx.rule_mode ORDER BY s.last_reported_at DESC, rx.rule_mode))[1], NULL,
      rx.capability_id, rx.technique_external_id, rx.function,
      coalesce(rx.technique_external_id, ''), coalesce(rx.function, ''),
      bool_or(rx.measures), min(rx.reach)
    FROM public.asset_evidence e
    JOIN public.tenants tn ON tn.id = e.tenant_id
    JOIN public.asset_evidence_sources s ON s.tenant_id = e.tenant_id AND s.asset_evidence_id = e.id
    JOIN public.observation_rule_effects rx ON rx.asset_evidence_source_id = s.id AND rx.tenant_id = s.tenant_id
    WHERE e.definition_id = ANY(v_ids) AND s.status = 'open'
    GROUP BY s.tenant_id, e.definition_id, rx.rule_id, rx.capability_id, rx.technique_external_id, rx.function
  ),
  held AS (
    SELECT m.id, m.definition_id, coalesce(m.rule_id::text, m.source) AS owner_key, m.capability_id, m.measures, m.reach, m.rule_name, m.rule_mode,
      coalesce(m.technique_external_id, '') AS technique_key, coalesce(m.function, '') AS function_key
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
    RETURNING m.tenant_id, m.definition_id, m.capability_id, m.technique_external_id, m.origin, m.rule_id, m.rule_name, m.source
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
    INSERT INTO public.finding_definition_mappings AS m (id, tenant_id, definition_id, capability_id, technique_external_id, function, measures, reach, origin, rule_id, rule_name, rule_mode, source)
    SELECT gen_random_uuid(), p.tenant_id, p.definition_id, p.capability_id, p.technique_external_id, p.function, p.measures, p.reach,
      CASE WHEN p.rule_id IS NULL THEN 'source' ELSE 'rule' END, p.rule_id, p.rule_name, p.rule_mode, p.source
    FROM paired p
    WHERE p.held_id IS NULL
    ORDER BY p.definition_id, p.capability_id, p.technique_key, p.function_key, p.rule_id NULLS FIRST, p.source NULLS FIRST
    ON CONFLICT DO NOTHING
    RETURNING m.tenant_id, m.definition_id, m.capability_id, m.technique_external_id, m.origin, m.rule_id, m.rule_name, m.source
  )
  INSERT INTO public.finding_definition_mapping_changes (id, tenant_id, definition_id, capability_id, technique_external_id, change, cause, origin, rule_id, rule_name, source)
  SELECT gen_random_uuid(), c.tenant_id, c.definition_id, c.capability_id, c.technique_external_id, c.change,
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
CREATE TRIGGER observation_rule_effects_apply_mapping_rules
  AFTER INSERT ON observation_rule_effects
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
CREATE TRIGGER observation_rule_effects_reapply_mapping_rules
  AFTER UPDATE ON observation_rule_effects
  REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
CREATE TRIGGER observation_rule_effects_unapply_mapping_rules
  AFTER DELETE ON observation_rule_effects
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION apply_mapping_rules();
