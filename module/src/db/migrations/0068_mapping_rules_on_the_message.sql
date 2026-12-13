ALTER TABLE "measurement_rules" DISABLE TRIGGER "measurement_rules_notify_data_changed";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_tenant_name_uq";--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_changes" DROP CONSTRAINT "finding_definition_mapping_changes_cause_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_code_pattern_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_condition_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "rule_group_id" uuid;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "sub_source" text;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "code_match" text;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "code_value" text;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "name_match" text;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "name_value" text;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "mode" text DEFAULT 'add' NOT NULL;--> statement-breakpoint
-- A glob on the identifier becomes the anchored expression it stood for, or an exact code without a
-- wildcard. Changes no condition, so the rules' values stay as they are.
UPDATE "measurement_rules" SET
  "rule_group_id" = "id",
  "code_match" = CASE WHEN "code_pattern" ~ '[*?]' THEN 'regex' WHEN "code_pattern" IS NOT NULL THEN 'exact' END,
  "code_value" = CASE
    WHEN "code_pattern" ~ '[*?]' THEN '^' || replace(replace(regexp_replace("code_pattern", '([.+^$()\[\]{}|\\])', '\\\1', 'g'), '*', '.*'), '?', '.') || '$'
    ELSE "code_pattern"
  END;--> statement-breakpoint
ALTER TABLE "measurement_rules" ALTER COLUMN "rule_group_id" SET NOT NULL;--> statement-breakpoint
CREATE INDEX "measurement_rules_group_idx" ON "measurement_rules" USING btree ("rule_group_id");--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "code_pattern";--> statement-breakpoint
DROP FUNCTION public.mapping_rule_like(text);--> statement-breakpoint
-- An exact value ignores case and folds runs of whitespace; an expression is matched unanchored and
-- case-insensitively. No match set holds.
CREATE FUNCTION public.mapping_rule_text_matches(value text, match text, pattern text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$
  SELECT CASE match
    WHEN 'exact' THEN coalesce(btrim(regexp_replace(lower(value), '\s+', ' ', 'g')) = btrim(regexp_replace(lower(pattern), '\s+', ' ', 'g')), false)
    WHEN 'regex' THEN coalesce(value ~* pattern, false)
    ELSE true
  END
$function$;--> statement-breakpoint
-- The one writer of `finding_definition_mappings`. Each statement writing rules, rule techniques or
-- findings filing new definitions, or observations a rule on a source may target, recomputes in one
-- pass the values the enabled rules assert on what it touched; each statement writing an observation's
-- effects, opening or closing an observation that carries some, or deleting one, recomputes the values
-- the sources assert on its definitions. A rule pass touching a `replace` rule then recomputes the
-- sources' values on the definitions it targeted or targets. Only the values that change are written
-- and logged. `app.mapping_cause`, set for the transaction, names the cause where the operation alone
-- does not, and recomputes every rule an update touches, changed or not.
-- Its statements are estimated far above what they cost, and compiling them would take longer than
-- running them.
CREATE OR REPLACE FUNCTION public.apply_mapping_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SET jit TO off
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
  v_tenant uuid;
  v_replacing uuid[];
  v_replaced uuid[];
  v_follow_cause text;
  v_rule_ids uuid[];
  v_rule_cause text;
  v_then_replaced uuid[];
  v_then_sources uuid[];
  -- Whether a rule `r` targets a definition `d`: a source or sub-source through any of its observations.
  v_matches constant text := $match$
    (r.kind IS NULL OR d.kind = r.kind)
    AND public.mapping_rule_text_matches(d.identifier, r.code_match, r.code_value)
    AND public.mapping_rule_text_matches(d.name, r.name_match, r.name_value)
    AND (r.tests_family IS NULL OR d.tests_family = r.tests_family)
    AND (r.tests_function IS NULL OR d.tests_function = r.tests_function)
    AND (num_nonnulls(r.source, r.sub_source) = 0 OR EXISTS (
      SELECT 1 FROM public.asset_evidence re
      JOIN public.asset_evidence_sources rs ON rs.asset_evidence_id = re.id AND rs.tenant_id = re.tenant_id
      WHERE re.definition_id = d.id AND re.tenant_id = d.tenant_id
        AND (r.source IS NULL OR rs.source = r.source)
        AND (r.sub_source IS NULL OR rs.sub_source = r.sub_source)
    ))
  $match$;
BEGIN
  IF TG_TABLE_NAME = 'measurement_rules' AND TG_OP = 'DELETE' THEN
    v_ids := ARRAY[OLD.id];
    v_causes := ARRAY[coalesce(v_setting, 'rule_deleted')];
    v_deleted := OLD.id;
    IF OLD.mode = 'replace' THEN
      v_replacing := v_ids;
    END IF;
  ELSIF TG_TABLE_NAME = 'measurement_rules' AND TG_OP = 'INSERT' THEN
    SELECT array_agg(n.id), array_agg(coalesce(v_setting, 'rule_created')), array_agg(n.id) FILTER (WHERE n.mode = 'replace')
    INTO v_ids, v_causes, v_replacing
    FROM new_rows n;
  ELSIF TG_TABLE_NAME = 'measurement_rules' THEN
    SELECT array_agg(n.id), array_agg(coalesce(v_setting, CASE
        WHEN o.enabled AND NOT n.enabled THEN 'rule_disabled'
        WHEN n.enabled AND NOT o.enabled THEN 'rule_enabled'
        ELSE 'rule_edited'
      END)), array_agg(n.id) FILTER (WHERE 'replace' IN (n.mode, o.mode))
    INTO v_ids, v_causes, v_replacing
    FROM new_rows n
    JOIN old_rows o ON o.id = n.id
    WHERE v_setting IS NOT NULL
      OR (n.enabled, n.capability_id, n.source, n.sub_source, n.kind, n.code_match, n.code_value, n.name_match, n.name_value, n.tests_family, n.tests_function, n.mode, n.measures, n.reach)
        IS DISTINCT FROM (o.enabled, o.capability_id, o.source, o.sub_source, o.kind, o.code_match, o.code_value, o.name_match, o.name_value, o.tests_family, o.tests_function, o.mode, o.measures, o.reach);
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
      WHERE r.tenant_id = n.tenant_id AND (r.kind IS NULL OR r.kind = n.kind) AND r.enabled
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
  ELSIF TG_TABLE_NAME = 'asset_evidence_sources' AND TG_OP = 'INSERT' THEN
    -- Only a rule on a source or sub-source can start targeting a definition on a new observation.
    IF NOT EXISTS (
      SELECT 1 FROM public.measurement_rules r
      WHERE r.tenant_id IN (SELECT DISTINCT n.tenant_id FROM new_rows n) AND r.enabled AND num_nonnulls(r.source, r.sub_source) > 0
    ) THEN
      RETURN NULL;
    END IF;
    v_by_definition := true;
    SELECT array_agg(DISTINCT d.id) INTO v_ids
    FROM new_rows n
    JOIN public.asset_evidence e ON e.id = n.asset_evidence_id AND e.tenant_id = n.tenant_id
    JOIN public.finding_definitions d ON d.id = e.definition_id AND d.tenant_id = e.tenant_id
    WHERE EXISTS (
      SELECT 1 FROM public.measurement_rules r
      WHERE r.tenant_id = n.tenant_id AND r.enabled AND num_nonnulls(r.source, r.sub_source) > 0
        AND (r.source IS NULL OR r.source = n.source)
        AND (r.sub_source IS NULL OR r.sub_source = n.sub_source)
        AND (r.kind IS NULL OR d.kind = r.kind)
        AND public.mapping_rule_text_matches(d.identifier, r.code_match, r.code_value)
        AND public.mapping_rule_text_matches(d.name, r.name_match, r.name_value)
        AND (r.tests_family IS NULL OR d.tests_family = r.tests_family)
        AND (r.tests_function IS NULL OR d.tests_function = r.tests_function)
        AND NOT EXISTS (SELECT 1 FROM public.finding_definition_mappings m WHERE m.definition_id = d.id AND m.rule_id = r.id)
    );
  ELSIF TG_TABLE_NAME = 'asset_evidence_sources' THEN
    v_by_definition := true;
    v_origin := 'source';
    IF TG_OP = 'UPDATE' THEN
      v_rule_cause := 'source_changed';
      -- An observation moved to another source, sub-source or finding changes what a rule on a source
      -- targets on both definitions.
      IF EXISTS (
        SELECT 1 FROM public.measurement_rules r
        WHERE r.tenant_id IN (SELECT DISTINCT n.tenant_id FROM new_rows n) AND r.enabled AND num_nonnulls(r.source, r.sub_source) > 0
      ) THEN
        SELECT array_agg(DISTINCT e.definition_id) INTO v_rule_ids
        FROM new_rows n
        JOIN old_rows o ON o.id = n.id
        CROSS JOIN LATERAL (VALUES (n.asset_evidence_id, n.source, n.sub_source), (o.asset_evidence_id, o.source, o.sub_source)) a (evidence_id, source, sub_source)
        JOIN public.asset_evidence e ON e.id = a.evidence_id AND e.tenant_id = n.tenant_id
        WHERE (n.source, n.sub_source, n.asset_evidence_id) IS DISTINCT FROM (o.source, o.sub_source, o.asset_evidence_id)
          AND EXISTS (
            SELECT 1 FROM public.measurement_rules r
            WHERE r.tenant_id = n.tenant_id AND r.enabled AND num_nonnulls(r.source, r.sub_source) > 0
              AND (r.source IS NULL OR r.source = a.source)
              AND (r.sub_source IS NULL OR r.sub_source = a.sub_source)
          );
      END IF;
      -- Every sync updates its observations: a tenant holding no effects pays no join.
      IF EXISTS (
        SELECT 1 FROM public.asset_evidence_source_effects fx
        WHERE fx.tenant_id IN (SELECT DISTINCT n.tenant_id FROM new_rows n)
      ) THEN
        -- The opened, closed or moved observations first: a re-report rarely changes one.
        WITH flipped AS MATERIALIZED (
          SELECT n.id, n.tenant_id, n.asset_evidence_id, o.asset_evidence_id AS old_evidence_id
          FROM new_rows n
          JOIN old_rows o ON o.id = n.id
          WHERE (n.status = 'open') <> (o.status = 'open')
            OR (n.source, n.sub_source, n.asset_evidence_id) IS DISTINCT FROM (o.source, o.sub_source, o.asset_evidence_id)
        )
        SELECT array_agg(DISTINCT e.definition_id) INTO v_ids
        FROM flipped f
        JOIN public.asset_evidence e ON e.id IN (f.asset_evidence_id, f.old_evidence_id) AND e.tenant_id = f.tenant_id
        WHERE EXISTS (SELECT 1 FROM public.asset_evidence_source_effects fx WHERE fx.asset_evidence_source_id = f.id);
      END IF;
    ELSE
      v_rule_cause := 'source_closed';
      SELECT array_agg(DISTINCT e.definition_id) INTO v_ids
      FROM old_rows o
      JOIN public.asset_evidence e ON e.id = o.asset_evidence_id AND e.tenant_id = o.tenant_id
      WHERE EXISTS (
        SELECT 1 FROM public.finding_definition_mappings m
        WHERE m.tenant_id = e.tenant_id AND m.definition_id = e.definition_id AND m.origin = 'source'
      );
      -- A rule on a source loses a definition whose last observation of that source goes.
      SELECT array_agg(DISTINCT e.definition_id) INTO v_rule_ids
      FROM old_rows o
      JOIN public.asset_evidence e ON e.id = o.asset_evidence_id AND e.tenant_id = o.tenant_id
      WHERE EXISTS (
        SELECT 1 FROM public.finding_definition_mappings m
        JOIN public.measurement_rules r ON r.id = m.rule_id AND r.tenant_id = m.tenant_id
        WHERE m.tenant_id = e.tenant_id AND m.definition_id = e.definition_id AND m.origin = 'rule'
          AND num_nonnulls(r.source, r.sub_source) > 0
          AND (r.source IS NULL OR r.source = o.source)
          AND (r.sub_source IS NULL OR r.sub_source = o.sub_source)
      );
    END IF;
    v_causes := array_fill(coalesce(v_setting, 'source_closed'), ARRAY[coalesce(cardinality(v_ids), 0)]);
  ELSIF TG_TABLE_NAME = 'asset_evidence' AND TG_OP = 'DELETE' THEN
    v_by_definition := true;
    v_origin := 'source';
    v_rule_cause := 'source_closed';
    SELECT array_agg(DISTINCT o.definition_id) INTO v_ids
    FROM old_rows o
    WHERE EXISTS (
      SELECT 1 FROM public.finding_definition_mappings m
      WHERE m.tenant_id = o.tenant_id AND m.definition_id = o.definition_id AND m.origin = 'source'
    );
    -- Its observations are gone already: a rule on a source holding the definition is recomputed.
    SELECT array_agg(DISTINCT o.definition_id) INTO v_rule_ids
    FROM old_rows o
    WHERE EXISTS (
      SELECT 1 FROM public.finding_definition_mappings m
      JOIN public.measurement_rules r ON r.id = m.rule_id AND r.tenant_id = m.tenant_id
      WHERE m.tenant_id = o.tenant_id AND m.definition_id = o.definition_id AND m.origin = 'rule'
        AND num_nonnulls(r.source, r.sub_source) > 0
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
        WHERE r.tenant_id = d.tenant_id AND (r.kind IS NULL OR r.kind = d.kind) AND r.enabled
      )
      AND NOT EXISTS (SELECT 1 FROM public.finding_definition_mappings m WHERE m.definition_id = d.id)
      AND NOT EXISTS (SELECT 1 FROM public.finding_definition_mapping_changes c WHERE c.tenant_id = d.tenant_id AND c.definition_id = d.id);
  END IF;

  -- The rules on a source first, then the sources' values a `replace` rule among them may have started
  -- or stopped replacing, then the other sources' values the statement touched. A deleted observation's
  -- values fall because it closed, a `replace` rule only ever giving values back on a delete.
  IF v_rule_ids IS NOT NULL THEN
    SELECT array_agg(x.id) INTO v_then_replaced
    FROM unnest(v_rule_ids) AS x (id)
    WHERE (TG_OP = 'UPDATE' OR x.id <> ALL(coalesce(v_ids, '{}')))
      AND EXISTS (
        SELECT 1 FROM public.asset_evidence e
        JOIN public.asset_evidence_sources s ON s.asset_evidence_id = e.id AND s.tenant_id = e.tenant_id
        JOIN public.asset_evidence_source_effects fx ON fx.asset_evidence_source_id = s.id AND fx.tenant_id = s.tenant_id
        WHERE e.definition_id = x.id
      );
    SELECT array_agg(x.id) INTO v_then_sources FROM unnest(v_ids) AS x (id) WHERE x.id <> ALL(coalesce(v_then_replaced, '{}'));
    v_ids := v_rule_ids;
    v_causes := array_fill(coalesce(v_setting, v_rule_cause), ARRAY[cardinality(v_ids)]);
    v_origin := 'rule';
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

  -- A rule write takes this lock exclusively before its first statement, so it never interleaves
  -- with a transaction already writing the same tenant's mapping: their row locks cannot cross.
  FOR v_tenant IN
    SELECT DISTINCT t.tenant_id FROM (
      SELECT d.tenant_id FROM public.finding_definitions d WHERE v_by_definition AND d.id = ANY(v_ids)
      UNION ALL
      SELECT r.tenant_id FROM public.measurement_rules r WHERE NOT v_by_definition AND r.id = ANY(v_ids)
    ) t
    ORDER BY t.tenant_id
  LOOP
    PERFORM pg_advisory_xact_lock_shared(1568, hashtext(v_tenant::text));
  END LOOP;

  IF v_replacing IS NOT NULL THEN
    SELECT array_agg(DISTINCT m.definition_id) INTO v_replaced
    FROM public.finding_definition_mappings m
    WHERE m.rule_id = ANY(v_replacing) AND m.origin = 'rule';
    SELECT u.cause INTO v_follow_cause FROM unnest(v_ids, v_causes) AS u(id, cause) WHERE u.id = ANY(v_replacing) LIMIT 1;
  END IF;

  LOOP
    -- `$5` is the cause of an added value where it differs from the cause of a fallen one, `$2`.
    FOR v_cause, v_scope IN SELECT u.cause, array_agg(u.id) FROM unnest(v_ids, v_causes) AS u(id, cause) GROUP BY u.cause LOOP
      -- The held values are locked, and the new ones inserted, in one order, so two passes on the
      -- same definitions wait on each other instead of deadlocking.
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
          JOIN public.finding_definitions d ON d.tenant_id = r.tenant_id
          CROSS JOIN LATERAL (
            SELECT NULL::text, NULL::text
            UNION ALL
            SELECT mt.technique_external_id, mt.function FROM public.measurement_rule_techniques mt WHERE mt.rule_id = r.id AND mt.tenant_id = r.tenant_id
          ) t (technique_external_id, function)
          WHERE $4 = 'rule' AND %1$s = ANY($1) AND r.enabled AND r.id IS DISTINCT FROM $3 AND %3$s
          UNION ALL
          -- A source asserts a value while one of its open observations on the definition carries it,
          -- through any of its connections, and no enabled `replace` rule targets the definition; their
          -- reaches read as the lowest.
          SELECT s.tenant_id, e.definition_id, NULL::uuid, s.source, fx.capability_id, fx.technique_external_id, fx.function,
            coalesce(fx.technique_external_id, ''), coalesce(fx.function, ''),
            bool_or(fx.measures), min(fx.reach)
          FROM public.asset_evidence e
          JOIN public.tenants tn ON tn.id = e.tenant_id
          JOIN public.asset_evidence_sources s ON s.tenant_id = e.tenant_id AND s.asset_evidence_id = e.id
          JOIN public.asset_evidence_source_effects fx ON fx.asset_evidence_source_id = s.id AND fx.tenant_id = s.tenant_id
          WHERE $4 = 'source' AND e.definition_id = ANY($1) AND s.status = 'open'
            AND NOT EXISTS (
              SELECT 1 FROM public.finding_definitions d
              JOIN public.measurement_rules r ON r.tenant_id = d.tenant_id
              WHERE d.id = e.definition_id AND d.tenant_id = e.tenant_id
                AND r.enabled AND r.mode = 'replace' AND r.id IS DISTINCT FROM $3 AND %3$s
            )
          GROUP BY s.tenant_id, e.definition_id, s.source, fx.capability_id, fx.technique_external_id, fx.function
        ),
        held AS (
          SELECT m.id, m.definition_id, coalesce(m.rule_id::text, m.source) AS owner_key, m.capability_id, m.measures, m.reach,
            coalesce(m.technique_external_id, '') AS technique_key, coalesce(m.function, '') AS function_key
          FROM public.finding_definition_mappings m
          WHERE %2$s = ANY($1) AND m.origin = $4
            AND EXISTS (SELECT 1 FROM public.tenants tn WHERE tn.id = m.tenant_id)
        ),
        -- A full join has no nested-loop plan: the two sides are hashed or merged whatever their
        -- estimates, which a rule edit on thousands of definitions leaves far too low.
        paired AS (
          SELECT h.id AS held_id, h.measures AS held_measures, h.reach AS held_reach, x.*
          FROM (SELECT d.*, coalesce(d.rule_id::text, d.source) AS owner_key FROM desired d) x
          FULL JOIN held h
            ON (x.definition_id, x.owner_key, x.capability_id, x.technique_key, x.function_key)
              = (h.definition_id, h.owner_key, h.capability_id, h.technique_key, h.function_key)
        ),
        fell AS (
          DELETE FROM public.finding_definition_mappings m
          USING paired p
          WHERE m.id = p.held_id AND p.owner_key IS NULL
          RETURNING m.tenant_id, m.definition_id, m.capability_id, m.technique_external_id, m.rule_id, m.source
        ),
        kept AS (
          UPDATE public.finding_definition_mappings m
          SET measures = p.measures, reach = p.reach, last_asserted_at = now()
          FROM paired p
          WHERE m.id = p.held_id AND p.owner_key IS NOT NULL AND (p.held_measures, p.held_reach) IS DISTINCT FROM (p.measures, p.reach)
          RETURNING m.id
        ),
        added AS (
          INSERT INTO public.finding_definition_mappings AS m (id, tenant_id, definition_id, capability_id, technique_external_id, function, measures, reach, origin, rule_id, source)
          SELECT gen_random_uuid(), p.tenant_id, p.definition_id, p.capability_id, p.technique_external_id, p.function, p.measures, p.reach, $4, p.rule_id, p.source
          FROM paired p
          WHERE p.held_id IS NULL
          ORDER BY p.definition_id, p.capability_id, p.technique_key, p.function_key, p.rule_id NULLS FIRST, p.source NULLS FIRST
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
        CASE WHEN v_by_definition THEN 'm.definition_id' ELSE 'm.rule_id' END,
        v_matches)
      USING v_scope, v_cause, v_deleted, v_origin, coalesce(v_added_cause, v_cause);
    END LOOP;

    IF v_then_replaced IS NOT NULL THEN
      v_ids := v_then_replaced;
      v_then_replaced := NULL;
      v_origin := 'source';
      v_causes := array_fill('rule_replaces_sources'::text, ARRAY[cardinality(v_ids)]);
      v_added_cause := coalesce(v_setting, v_rule_cause);
      CONTINUE;
    END IF;
    IF v_then_sources IS NOT NULL THEN
      v_ids := v_then_sources;
      v_then_sources := NULL;
      v_origin := 'source';
      v_causes := array_fill(coalesce(v_setting, 'source_closed'), ARRAY[cardinality(v_ids)]);
      v_added_cause := coalesce(v_setting, 'source_asserted');
      CONTINUE;
    END IF;
    EXIT WHEN v_origin = 'source';

    -- The sources' values on the definitions a `replace` rule targeted or targets now follow it.
    IF v_replacing IS NOT NULL THEN
      SELECT array_agg(DISTINCT u.id) INTO v_ids
      FROM (
        SELECT unnest(v_replaced) AS id
        UNION
        SELECT m.definition_id FROM public.finding_definition_mappings m WHERE m.rule_id = ANY(v_replacing) AND m.origin = 'rule'
      ) u
      WHERE EXISTS (
        SELECT 1 FROM public.asset_evidence e
        JOIN public.asset_evidence_sources s ON s.asset_evidence_id = e.id AND s.tenant_id = e.tenant_id
        JOIN public.asset_evidence_source_effects fx ON fx.asset_evidence_source_id = s.id AND fx.tenant_id = s.tenant_id
        WHERE e.definition_id = u.id
      );
    ELSIF v_by_definition AND EXISTS (
      SELECT 1 FROM public.measurement_rules r
      JOIN public.finding_definitions d ON d.tenant_id = r.tenant_id
      WHERE d.id = ANY(v_ids) AND r.enabled AND r.mode = 'replace'
    ) THEN
      SELECT array_agg(DISTINCT m.definition_id) INTO v_ids
      FROM public.finding_definition_mappings m
      WHERE m.definition_id = ANY(v_ids) AND m.origin = 'source';
      v_follow_cause := coalesce(v_setting, 'definition_filed');
    ELSE
      v_ids := NULL;
    END IF;
    EXIT WHEN v_ids IS NULL;

    v_by_definition := true;
    v_origin := 'source';
    v_causes := array_fill('rule_replaces_sources'::text, ARRAY[cardinality(v_ids)]);
    v_added_cause := v_follow_cause;
  END LOOP;

  RETURN CASE WHEN TG_LEVEL = 'ROW' THEN OLD END;
END
$function$;--> statement-breakpoint
CREATE TRIGGER asset_evidence_sources_apply_mapping_rules
  AFTER INSERT ON asset_evidence_sources
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION apply_mapping_rules();--> statement-breakpoint
ALTER TABLE "finding_definition_mapping_changes" ADD CONSTRAINT "finding_definition_mapping_changes_cause_ck" CHECK ("finding_definition_mapping_changes"."cause" IN ('carried_over', 'definition_filed', 'rule_created', 'rule_edited', 'rule_enabled', 'rule_disabled', 'rule_deleted', 'removed_by_user', 'restored_by_user', 'source_asserted', 'source_closed', 'source_changed', 'rule_replaces_sources'));--> statement-breakpoint
SELECT set_config('app.mapping_cause', 'carried_over', true);--> statement-breakpoint
-- A converted expression past the bound cannot be kept.
DO $$
DECLARE
  v_dropped text;
  v_count integer;
BEGIN
  SELECT count(*), string_agg(format('%s (%s)', "name", "tenant_id"), ', ' ORDER BY "tenant_id", "name")
  INTO v_count, v_dropped
  FROM "measurement_rules" WHERE char_length("code_value") > 200;
  IF v_count > 0 THEN
    RAISE NOTICE 'Deleting % measurement rules whose converted code expression exceeds 200 characters: %', v_count, v_dropped;
  END IF;
  DELETE FROM "measurement_rules" WHERE char_length("code_value") > 200;
END
$$;--> statement-breakpoint
-- A family's default rules become one rule per family, under the id of its first control's. A tenant
-- rule already named after the family keeps its name.
UPDATE "measurement_rules" r SET "rule_group_id" = g."id", "name" = f."family" || ' family' || CASE
  WHEN EXISTS (
    SELECT 1 FROM "measurement_rules" c
    WHERE c."tenant_id" = r."tenant_id" AND NOT c."is_default" AND c."name" = f."family" || ' family'
  ) THEN ' (built-in)' ELSE '' END
FROM (VALUES ('EDR', 'EDR'), ('XDR', 'EDR'), ('SIEM', 'SIEM'), ('NDR', 'NDR'), ('ISPM', 'IDP'), ('LLM_FIREWALL', 'AIGW'), ('AI_GATEWAY', 'AIGW')) AS f ("family", "first_control")
JOIN "measurement_rules" g ON g."is_default" AND g."name" = f."family" || ' family: ' || f."first_control"
WHERE r."is_default" AND r."tenant_id" = g."tenant_id" AND r."tests_family" = f."family" AND r."type" = 'mapping'
  AND r."name" LIKE f."family" || ' family: %';--> statement-breakpoint
-- One rule on the `tls-pqc` tool's expectations measures the post-quantum key exchange in place of one
-- per check, keeping the id of the hybrid key exchange check's. Only for a tenant that left the six as
-- seeded: a tenant that disabled one or named a technique on one keeps them as converted.
CREATE TEMPORARY TABLE "tls_pqc_collapsed" AS
SELECT o."tenant_id"
FROM "measurement_rules" o
WHERE o."is_default" AND o."name" LIKE 'tls-pqc: % measures the post-quantum key exchange'
GROUP BY o."tenant_id"
HAVING count(*) = 6 AND bool_and(o."enabled")
  AND bool_or(o."name" = 'tls-pqc: Hybrid key exchange measures the post-quantum key exchange')
  AND bool_and(NOT EXISTS (SELECT 1 FROM "measurement_rule_techniques" t WHERE t."rule_id" = o."id"));--> statement-breakpoint
UPDATE "measurement_rules" k SET
  "name" = 'tls-pqc: every check measures the post-quantum key exchange' || CASE
    WHEN EXISTS (
      SELECT 1 FROM "measurement_rules" c
      WHERE c."tenant_id" = k."tenant_id" AND NOT c."is_default" AND c."name" = 'tls-pqc: every check measures the post-quantum key exchange'
    ) THEN ' (built-in)' ELSE '' END,
  "sub_source" = 'tls-pqc',
  "code_match" = NULL,
  "code_value" = NULL
WHERE k."is_default" AND k."name" = 'tls-pqc: Hybrid key exchange measures the post-quantum key exchange'
  AND k."tenant_id" IN (SELECT "tenant_id" FROM "tls_pqc_collapsed");--> statement-breakpoint
DELETE FROM "measurement_rules"
WHERE "is_default" AND "name" LIKE 'tls-pqc: % measures the post-quantum key exchange'
  AND "name" NOT LIKE 'tls-pqc: every check %'
  AND "tenant_id" IN (SELECT "tenant_id" FROM "tls_pqc_collapsed");--> statement-breakpoint
DROP TABLE "tls_pqc_collapsed";--> statement-breakpoint
SELECT set_config('app.mapping_cause', '', true);--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_tenant_name_uq" UNIQUE("tenant_id","name","capability_id");--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_source_ck" CHECK (char_length("measurement_rules"."source") BETWEEN 1 AND 200);--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_sub_source_ck" CHECK (char_length("measurement_rules"."sub_source") BETWEEN 1 AND 200);--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_code_ck" CHECK (("measurement_rules"."code_match" IS NULL) = ("measurement_rules"."code_value" IS NULL)
    AND "measurement_rules"."code_match" IN ('exact', 'regex')
    AND char_length("measurement_rules"."code_value") BETWEEN 1 AND 200);--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_name_ck" CHECK (("measurement_rules"."name_match" IS NULL) = ("measurement_rules"."name_value" IS NULL)
    AND "measurement_rules"."name_match" IN ('exact', 'regex')
    AND char_length("measurement_rules"."name_value") BETWEEN 1 AND 200);--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_mode_ck" CHECK ("measurement_rules"."mode" IN ('add', 'replace'));--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_condition_ck" CHECK (num_nonnulls("measurement_rules"."source", "measurement_rules"."sub_source", "measurement_rules"."kind", "measurement_rules"."code_value", "measurement_rules"."name_value", "measurement_rules"."tests_family", "measurement_rules"."tests_function") > 0
    AND num_nonnulls("measurement_rules"."misconfiguration_check", "measurement_rules"."misconfiguration_kind") = CASE "measurement_rules"."type" WHEN 'misconfiguration' THEN 2 ELSE 0 END);--> statement-breakpoint
ALTER TABLE "measurement_rules" ENABLE TRIGGER "measurement_rules_notify_data_changed";
