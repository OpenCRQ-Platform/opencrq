import { sql } from 'drizzle-orm';
import { expect } from 'vitest';
import { db } from '../setup/db';

const CARRIED = sql`
  SELECT s.tenant_id, e.definition_id, fx.capability_id, fx.technique_external_id, fx.function, NULL::uuid AS rule_id, s.source,
    NULL::text AS rule_name, NULL::text AS rule_mode, fx.measures, fx.reach, s.last_reported_at AS reported_at
  FROM asset_evidence e
  JOIN asset_evidence_sources s ON s.tenant_id = e.tenant_id AND s.asset_evidence_id = e.id
  JOIN asset_evidence_source_effects fx ON fx.asset_evidence_source_id = s.id AND fx.tenant_id = s.tenant_id
  WHERE s.status = 'open'
    AND NOT EXISTS (
      SELECT 1 FROM observation_rule_effects rx
      WHERE rx.asset_evidence_source_id = s.id AND rx.tenant_id = s.tenant_id AND rx.rule_mode = 'replace'
    )
  UNION ALL
  SELECT s.tenant_id, e.definition_id, rx.capability_id, rx.technique_external_id, rx.function, rx.rule_id, NULL,
    rx.rule_name, rx.rule_mode, rx.measures, rx.reach, s.last_reported_at
  FROM asset_evidence e
  JOIN asset_evidence_sources s ON s.tenant_id = e.tenant_id AND s.asset_evidence_id = e.id
  JOIN observation_rule_effects rx ON rx.asset_evidence_source_id = s.id AND rx.tenant_id = s.tenant_id
  WHERE s.status = 'open'`;

/** A full join only hashes or merges a plain equality, so the nullable columns are folded into one text. */
const valueKey = (alias: string) =>
  `concat_ws('|', ${alias}.definition_id, ${alias}.capability_id, coalesce(${alias}.technique_external_id, '-'), coalesce(${alias}.function, '-'), coalesce(${alias}.rule_id::text, '-'), coalesce(${alias}.source, '-'))`;
const VALUE_KEY = (alias: string) => sql.raw(valueKey(alias));
const BUCKET_KEY = (alias: string) =>
  sql.raw(`concat_ws('|', ${valueKey(alias)}, coalesce(${alias}.rule_name, '-'), coalesce(${alias}.rule_mode, '-'), ${alias}.measures, coalesce(${alias}.reach::text, '-'))`);

/**
 * Fails unless the stored mapping and its counts are what the open observations carry now, computed
 * from scratch: a write that left a definition underived shows here.
 */
export const expectMappingDerived = async (): Promise<void> => {
  const counts = await db.execute<{ row: string }>(sql`
    WITH stored AS (
      SELECT definition_id, capability_id, technique_external_id, function, rule_id, source, rule_name, rule_mode, measures, reach, carriers, latest_reported_at
      FROM finding_definition_mapping_carriers
    ),
    exact AS (
      SELECT x.definition_id, x.capability_id, x.technique_external_id, x.function, x.rule_id, x.source, x.rule_name, x.rule_mode, x.measures, x.reach,
        count(*)::int AS carriers, max(x.reported_at) AS latest_reported_at
      FROM (${CARRIED}) x
      GROUP BY x.definition_id, x.capability_id, x.technique_external_id, x.function, x.rule_id, x.source, x.rule_name, x.rule_mode, x.measures, x.reach
    )
    SELECT concat_ws(' ', CASE WHEN s.definition_id IS NULL THEN 'missing' WHEN x.definition_id IS NULL THEN 'extra' ELSE 'stale' END,
      coalesce(x.definition_id, s.definition_id), coalesce(x.capability_id, s.capability_id), coalesce(x.rule_id::text, x.source, s.rule_id::text, s.source),
      coalesce(x.rule_name, s.rule_name), x.carriers, s.carriers) AS row
    FROM exact x
    FULL JOIN stored s
      ON ${BUCKET_KEY('s')} = ${BUCKET_KEY('x')}
    WHERE s.definition_id IS NULL OR x.definition_id IS NULL OR s.carriers <> x.carriers OR s.latest_reported_at < x.latest_reported_at
    ORDER BY 1`);
  const mapping = await db.execute<{ row: string }>(sql`
    WITH desired AS (
      SELECT x.definition_id, x.capability_id, x.technique_external_id, x.function, x.rule_id, x.source,
        (array_agg(x.rule_name ORDER BY x.reported_at DESC, x.rule_name))[1] AS rule_name,
        (array_agg(x.rule_mode ORDER BY x.reported_at DESC, x.rule_mode))[1] AS rule_mode,
        bool_or(x.measures) AS measures, min(x.reach) AS reach
      FROM (${CARRIED}) x
      GROUP BY x.definition_id, x.capability_id, x.technique_external_id, x.function, x.rule_id, x.source
    ),
    held AS (
      SELECT definition_id, capability_id, technique_external_id, function, rule_id, source, rule_name, rule_mode, measures, reach
      FROM finding_definition_mappings
    )
    SELECT concat_ws(' ', CASE WHEN h.definition_id IS NULL THEN 'missing' WHEN d.definition_id IS NULL THEN 'extra' ELSE 'stale' END,
      coalesce(d.definition_id, h.definition_id), coalesce(d.capability_id, h.capability_id), coalesce(d.rule_id::text, d.source, h.rule_id::text, h.source),
      d.rule_name, h.rule_name, d.rule_mode, h.rule_mode, d.measures, h.measures, d.reach, h.reach) AS row
    FROM desired d
    FULL JOIN held h
      ON ${VALUE_KEY('h')} = ${VALUE_KEY('d')}
    WHERE h.definition_id IS NULL OR d.definition_id IS NULL
      OR (h.rule_name, h.rule_mode, h.measures, h.reach) IS DISTINCT FROM (d.rule_name, d.rule_mode, d.measures, d.reach)
    ORDER BY 1`);
  expect({ counts: counts.rows.map((r) => r.row), mapping: mapping.rows.map((r) => r.row) }).toEqual({ counts: [], mapping: [] });
};
