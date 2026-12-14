ALTER TABLE "asset_evidence" DROP CONSTRAINT "asset_evidence_uq";--> statement-breakpoint
ALTER TABLE "asset_evidence_history" ADD COLUMN "asset_evidence_source_id" uuid;--> statement-breakpoint
ALTER TABLE "asset_evidence_history" ADD CONSTRAINT "asset_evidence_history_source_tenant_fk" FOREIGN KEY ("asset_evidence_source_id","tenant_id") REFERENCES "public"."asset_evidence_sources"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_evidence_history_tenant_source_idx" ON "asset_evidence_history" USING btree ("tenant_id","asset_evidence_source_id") WHERE "asset_evidence_history"."asset_evidence_source_id" IS NOT NULL;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.asset_evidence_derived_state(history public.asset_evidence_history[])
 RETURNS TABLE(state text, state_changed_at timestamp with time zone, entered_at timestamp with time zone, origin text, reappearances integer)
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
DECLARE
  current_row asset_evidence_history;
  previous_row asset_evidence_history;
  previous_origin_by_source jsonb := '{}';
  previous_origin text;
BEGIN
  reappearances := 0;
  FOR current_row IN SELECT h.* FROM unnest(history) h ORDER BY h.state_changed_at, h.id LOOP
    IF previous_row.id IS NULL OR previous_row.state <> current_row.state THEN
      entered_at := asset_evidence_history_entered_at(current_row.observed_at, current_row.state_changed_at, previous_row.state_changed_at);
    END IF;
    previous_origin := CASE
      WHEN current_row.asset_evidence_source_id IS NULL THEN previous_row.origin
      ELSE previous_origin_by_source ->> current_row.asset_evidence_source_id::text
    END;
    IF current_row.origin = 'exposed' AND previous_origin IN ('not_exposed', 'no_longer_reported') THEN
      reappearances := reappearances + 1;
    END IF;
    IF current_row.asset_evidence_source_id IS NOT NULL THEN
      previous_origin_by_source := previous_origin_by_source || jsonb_build_object(current_row.asset_evidence_source_id::text, current_row.origin);
    END IF;
    previous_row := current_row;
  END LOOP;
  state := previous_row.state;
  state_changed_at := previous_row.state_changed_at;
  origin := previous_row.origin;
  RETURN NEXT;
END
$function$;--> statement-breakpoint
-- Of each asset and definition the oldest finding stands and the others merge into it, as
-- `mergeFindings` (supporting-assets/repository.ts) merges them, statement for statement.
DO $merge$
DECLARE
  merged uuid[];
  survivor_of uuid[];
  survivors uuid[];
  handed_back uuid[];
  folded_ids uuid[];
  keeper_ids uuid[];
  differing integer := 0;
BEGIN
  SELECT coalesce(array_agg(g.id), '{}'), coalesce(array_agg(g.survivor_id), '{}') INTO merged, survivor_of
  FROM (
    SELECT e.id, first_value(e.id) OVER w AS survivor_id, row_number() OVER w AS rank
    FROM asset_evidence e
    WINDOW w AS (PARTITION BY e.supporting_asset_id, e.definition_id ORDER BY e.created_at, e.id)
  ) g
  WHERE g.rank > 1;
  IF cardinality(merged) = 0 THEN
    RAISE NOTICE 'one finding per asset and definition: 0 observations folded, 0 of them differing from the one kept';
    RETURN;
  END IF;
  survivors := ARRAY(SELECT DISTINCT s FROM unnest(survivor_of) s);

  PERFORM 1 FROM asset_evidence
  WHERE id = ANY(merged) OR id = ANY(survivors)
  ORDER BY supporting_asset_id, definition_id, id
  FOR UPDATE;

  handed_back := ARRAY(
    SELECT g.survivor_id
    FROM (
      SELECT p.merged_id AS finding_id, p.survivor_id FROM unnest(merged, survivor_of) p(merged_id, survivor_id)
      UNION SELECT x, x FROM unnest(survivors) x
    ) g
    JOIN asset_evidence f ON f.id = g.finding_id
    LEFT JOIN LATERAL (
      SELECT h.dismissal_type, h.dismissal_reason_code
      FROM asset_evidence_history h
      WHERE h.tenant_id = f.tenant_id AND h.asset_evidence_id = f.id
      ORDER BY h.state_changed_at DESC, h.id DESC
      LIMIT 1
    ) l ON true
    GROUP BY g.survivor_id
    HAVING count(DISTINCT (f.current_state, f.current_state_origin, l.dismissal_type, l.dismissal_reason_code)) > 1
  );

  UPDATE asset_evidence_history h SET asset_evidence_source_id = o.id
  FROM (
    SELECT DISTINCT ON (src.asset_evidence_id) src.asset_evidence_id, src.id, src.tenant_id
    FROM asset_evidence_sources src
    WHERE src.asset_evidence_id = ANY(merged) OR src.asset_evidence_id = ANY(survivors)
    ORDER BY src.asset_evidence_id, src.created_at, src.id
  ) o
  WHERE h.tenant_id = o.tenant_id AND h.asset_evidence_id = o.asset_evidence_id AND h.asset_evidence_source_id IS NULL;

  -- The fold of colliding observations, `foldCollidingObservations` there, to its END IF.
  SELECT coalesce(array_agg(r.id), '{}'), coalesce(array_agg(r.keeper_id), '{}') INTO folded_ids, keeper_ids
  FROM (
    SELECT src.id, first_value(src.id) OVER w AS keeper_id, row_number() OVER w AS rank
    FROM asset_evidence_sources src
    JOIN (
      SELECT p.merged_id AS finding_id, p.survivor_id FROM unnest(merged, survivor_of) p(merged_id, survivor_id)
      UNION SELECT x, x FROM unnest(survivors) x
    ) g ON g.finding_id = src.asset_evidence_id
    WINDOW w AS (
      PARTITION BY g.survivor_id, src.origin = 'manual',
        CASE WHEN src.origin <> 'manual' THEN src.connector_id END,
        CASE WHEN src.origin <> 'manual' THEN src.source_finding_id END
      ORDER BY src.observed_at DESC, src.id DESC
    )
  ) r
  WHERE r.rank > 1;
  IF cardinality(folded_ids) > 0 THEN
    SELECT count(*) INTO differing
    FROM unnest(folded_ids, keeper_ids) f(folded_id, keeper_id)
    JOIN asset_evidence_sources fo ON fo.id = f.folded_id
    JOIN asset_evidence ff ON ff.id = fo.asset_evidence_id
    JOIN asset_evidence_sources k ON k.id = f.keeper_id
    JOIN asset_evidence kf ON kf.id = k.asset_evidence_id
    WHERE (coalesce(fo.location_port, ff.misconfiguration_port), fo.location_protocol, fo.location_path, fo.location_url, fo.scope,
        fo.result, fo.status, fo.is_exposed, fo.installed_version, fo.fixed_version)
      IS DISTINCT FROM (coalesce(k.location_port, kf.misconfiguration_port), k.location_protocol, k.location_path, k.location_url, k.scope,
        k.result, k.status, k.is_exposed, k.installed_version, k.fixed_version)
      OR EXISTS (
        SELECT e.capability_id, e.technique_external_id, e.function FROM asset_evidence_source_effects e WHERE e.asset_evidence_source_id = fo.id
        EXCEPT
        SELECT e.capability_id, e.technique_external_id, e.function FROM asset_evidence_source_effects e WHERE e.asset_evidence_source_id = k.id
      )
      OR EXISTS (
        SELECT w.vendor, w.name, w.version FROM asset_evidence_source_software w WHERE w.asset_evidence_source_id = fo.id
        EXCEPT
        SELECT w.vendor, w.name, w.version FROM asset_evidence_source_software w WHERE w.asset_evidence_source_id = k.id
      );
    UPDATE asset_evidence_history h SET asset_evidence_source_id = f.keeper_id
    FROM unnest(folded_ids, keeper_ids) f(folded_id, keeper_id)
    WHERE h.asset_evidence_source_id = f.folded_id;
    UPDATE asset_evidence_sources k SET
      first_seen_at = least(k.first_seen_at, w.first_seen_at),
      last_seen_at = greatest(k.last_seen_at, w.last_seen_at),
      last_reported_at = greatest(k.last_reported_at, w.last_reported_at)
    FROM (
      SELECT f.keeper_id, min(src.first_seen_at) AS first_seen_at, max(src.last_seen_at) AS last_seen_at, max(src.last_reported_at) AS last_reported_at
      FROM unnest(folded_ids, keeper_ids) f(folded_id, keeper_id)
      JOIN asset_evidence_sources src ON src.id = f.folded_id
      GROUP BY f.keeper_id
    ) w
    WHERE k.id = w.keeper_id;
    DELETE FROM asset_evidence_sources WHERE id = ANY(folded_ids);
  END IF;
  IF differing > 0 THEN
    RAISE WARNING 'one finding per asset and definition: % observations folded, % of them differing from the one kept', cardinality(folded_ids), differing;
  ELSE
    RAISE NOTICE 'one finding per asset and definition: % observations folded, 0 of them differing from the one kept', cardinality(folded_ids);
  END IF;

  UPDATE asset_evidence_sources src SET
    asset_evidence_id = p.survivor_id,
    location_port = coalesce(src.location_port, m.misconfiguration_port)
  FROM unnest(merged, survivor_of) p(merged_id, survivor_id)
  JOIN asset_evidence m ON m.id = p.merged_id
  WHERE src.asset_evidence_id = p.merged_id;
  UPDATE asset_evidence_history h SET asset_evidence_id = p.survivor_id
  FROM unnest(merged, survivor_of) p(merged_id, survivor_id)
  JOIN asset_evidence m ON m.id = p.merged_id
  WHERE h.tenant_id = m.tenant_id AND h.asset_evidence_id = p.merged_id;
  UPDATE asset_evidence_verdicts v SET asset_evidence_id = p.survivor_id
  FROM unnest(merged, survivor_of) p(merged_id, survivor_id)
  WHERE v.asset_evidence_id = p.merged_id;

  UPDATE asset_evidence s SET
    marking_refs = CASE WHEN s.marking_refs @> u.refs THEN s.marking_refs ELSE u.refs END,
    evaluated_at = greatest(s.evaluated_at, u.evaluated_at)
  FROM (
    SELECT g.survivor_id,
      coalesce(array_agg(DISTINCT r.ref) FILTER (WHERE r.ref IS NOT NULL), '{}') AS refs,
      max(f.evaluated_at) AS evaluated_at
    FROM (
      SELECT p.merged_id AS finding_id, p.survivor_id FROM unnest(merged, survivor_of) p(merged_id, survivor_id)
      UNION SELECT x, x FROM unnest(survivors) x
    ) g
    JOIN asset_evidence f ON f.id = g.finding_id
    LEFT JOIN LATERAL unnest(f.marking_refs) r(ref) ON true
    GROUP BY g.survivor_id
  ) u
  WHERE s.id = u.survivor_id
    AND (NOT s.marking_refs @> u.refs OR s.evaluated_at IS DISTINCT FROM greatest(s.evaluated_at, u.evaluated_at));

  UPDATE finding_scores x SET asset_evidence_id = c.survivor_id
  FROM (
    SELECT DISTINCT ON (p.survivor_id) p.survivor_id, p.merged_id
    FROM unnest(merged, survivor_of) p(merged_id, survivor_id)
    JOIN finding_scores f ON f.asset_evidence_id = p.merged_id
    WHERE NOT EXISTS (SELECT 1 FROM finding_scores k WHERE k.asset_evidence_id = p.survivor_id)
    ORDER BY p.survivor_id, p.merged_id
  ) c
  WHERE x.asset_evidence_id = c.merged_id;
  UPDATE finding_score_history x SET asset_evidence_id = p.survivor_id
  FROM unnest(merged, survivor_of) p(merged_id, survivor_id)
  WHERE x.asset_evidence_id = p.merged_id;
  UPDATE asset_technique_scores x SET asset_evidence_id = p.survivor_id
  FROM unnest(merged, survivor_of) p(merged_id, survivor_id)
  WHERE x.asset_evidence_id = p.merged_id;
  UPDATE asset_posture_history x SET worst_asset_evidence_id = p.survivor_id
  FROM unnest(merged, survivor_of) p(merged_id, survivor_id)
  WHERE x.worst_asset_evidence_id = p.merged_id;
  INSERT INTO entry_openings (tenant_id, asset_evidence_id, supporting_asset_id, mitre_technique_id, cve_id, opening, threat)
  SELECT x.tenant_id, p.survivor_id, s.supporting_asset_id, x.mitre_technique_id, x.cve_id, x.opening, x.threat
  FROM unnest(merged, survivor_of) p(merged_id, survivor_id)
  JOIN entry_openings x ON x.asset_evidence_id = p.merged_id
  JOIN asset_evidence s ON s.id = p.survivor_id
  ON CONFLICT DO NOTHING;

  DELETE FROM asset_evidence WHERE id = ANY(merged);

  UPDATE asset_evidence e SET
    current_state = coalesce(d.state, 'applicable'),
    current_state_changed_at = coalesce(d.state_changed_at, e.created_at),
    current_state_since = coalesce(d.entered_at, e.created_at),
    current_state_origin = d.origin,
    reappearance_count = coalesce(d.reappearances, 0)
  FROM asset_evidence t
  CROSS JOIN LATERAL asset_evidence_derived_state((
    SELECT array_agg(h ORDER BY h.state_changed_at, h.id)
    FROM asset_evidence_history h
    WHERE h.tenant_id = t.tenant_id AND h.asset_evidence_id = t.id
  )) d
  WHERE t.id = ANY(survivors) AND e.id = t.id;
  UPDATE asset_evidence e SET
    latest_verdict_exposed = r.is_exposed,
    latest_verdict_observed_at = r.observed_at
  FROM asset_evidence t
  CROSS JOIN LATERAL (
    SELECT v.is_exposed, v.observed_at
    FROM asset_evidence_verdicts v
    WHERE v.tenant_id = t.tenant_id AND v.asset_evidence_id = t.id
    ORDER BY v.recorded_at DESC, v.observed_at DESC, v.id DESC
    LIMIT 1
  ) r
  WHERE t.id = ANY(survivors) AND e.id = t.id;

  IF cardinality(handed_back) > 0 THEN
    INSERT INTO asset_evidence_history (id, tenant_id, asset_evidence_id, state_changed_at, observed_at, state, reason, origin)
    SELECT gen_random_uuid(), e.tenant_id, e.id, now(), NULL, CASE
      WHEN EXISTS (
        SELECT 1 FROM asset_evidence_sources src
        WHERE src.tenant_id = e.tenant_id AND src.asset_evidence_id = e.id AND src.origin <> 'manual'
      ) THEN e.current_state
      ELSE 'applicable'
    END, NULL, 'reset'
    FROM asset_evidence e
    WHERE e.id = ANY(handed_back);
    INSERT INTO asset_evidence_history (id, tenant_id, asset_evidence_id, state_changed_at, observed_at, state, reason, origin)
    SELECT gen_random_uuid(), e.tenant_id, e.id, now() + interval '1 microsecond', d.observed_at, d.state, d.reason, d.origin
    FROM asset_evidence e
    CROSS JOIN LATERAL (
      SELECT
        CASE WHEN o.opened_at IS NOT NULL THEN 'applicable' ELSE 'dismissed' END AS state,
        CASE WHEN o.opened_at IS NOT NULL THEN 'exposed' WHEN o.reporting THEN 'not_exposed' ELSE 'no_longer_reported' END AS origin,
        CASE WHEN o.opened_at IS NOT NULL THEN o.opened_at WHEN o.reporting THEN o.closed_at ELSE o.silent_at END AS observed_at,
        CASE WHEN o.opened_at IS NOT NULL THEN o.opening_reason WHEN o.reporting THEN o.closing_reason END AS reason
      FROM (
        SELECT
          (array_agg(s.observed_at ORDER BY s.observed_at, s.id) FILTER (WHERE s.reporting AND s.exposed))[1] AS opened_at,
          (array_agg(s.reason ORDER BY s.observed_at, s.id) FILTER (WHERE s.reporting AND s.exposed))[1] AS opening_reason,
          bool_or(s.reporting) AS reporting,
          max(s.observed_at) FILTER (WHERE s.reporting OR s.exposed) AS closed_at,
          (array_agg(s.reason ORDER BY s.observed_at DESC, s.id DESC) FILTER (WHERE s.reporting))[1] AS closing_reason,
          max(s.observed_at) AS silent_at
        FROM (
          SELECT src.id, src.observed_at, src.reason,
            src.status IN ('open', 'fixed') AS reporting,
            CASE WHEN src.status IN ('open', 'fixed') THEN src.status = 'open' AND src.result IS DISTINCT FROM 'pass' ELSE src.is_exposed END AS exposed
          FROM asset_evidence_sources src
          WHERE src.tenant_id = e.tenant_id AND src.asset_evidence_id = e.id AND src.origin <> 'manual'
        ) s
        HAVING count(*) > 0
      ) o
    ) d
    WHERE e.id = ANY(handed_back);
  END IF;
END
$merge$;--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD CONSTRAINT "asset_evidence_uq" UNIQUE("supporting_asset_id","definition_id");
