import { sql } from 'drizzle-orm';

/**
 * Rewrites every finding's stored state and latest verdict from its logs in one pass: the
 * whole-table derivation the row-by-row triggers must agree with.
 */
export const rederiveFindingStates = sql`
  UPDATE asset_evidence e SET
    current_state = coalesce(d.state, 'applicable'),
    current_state_changed_at = coalesce(d.state_changed_at, e.created_at),
    current_state_since = coalesce(d.entered_at, e.created_at),
    latest_verdict_exposed = lv.is_exposed,
    latest_verdict_observed_at = lv.observed_at
  FROM (SELECT tenant_id, id AS asset_evidence_id FROM asset_evidence) t
  CROSS JOIN LATERAL asset_evidence_derived_state((
    SELECT array_agg(h ORDER BY h.state_changed_at, h.id)
    FROM asset_evidence_history h
    WHERE h.tenant_id = t.tenant_id AND h.asset_evidence_id = t.asset_evidence_id
  )) d
  LEFT JOIN LATERAL (
    SELECT v.is_exposed, v.observed_at
    FROM asset_evidence_verdicts v
    WHERE v.tenant_id = t.tenant_id AND v.asset_evidence_id = t.asset_evidence_id
    ORDER BY v.recorded_at DESC, v.observed_at DESC, v.id DESC
    LIMIT 1
  ) lv ON true
  WHERE e.id = t.asset_evidence_id AND e.tenant_id = t.tenant_id`;

/**
 * Rewrites every finding's stored transitions from its history in one pass, with the function the
 * history trigger calls: what the triggered writes and the bulk seed must agree with.
 */
export const rederiveFindingTransitions = sql`
  WITH derived AS MATERIALIZED (
    SELECT f.tenant_id, f.asset_evidence_id, d.id, d.state_changed_at, d.transition, d.last_reopened_at
    FROM (
      SELECT h.tenant_id, h.asset_evidence_id, array_agg(h ORDER BY h.state_changed_at, h.id) AS history
      FROM asset_evidence_history h
      GROUP BY h.tenant_id, h.asset_evidence_id
    ) f
    CROSS JOIN LATERAL asset_evidence_history_transitions(f.history) d
  ), removed AS (
    DELETE FROM asset_evidence_transitions x WHERE NOT EXISTS (SELECT 1 FROM derived d WHERE d.id = x.id)
  )
  INSERT INTO asset_evidence_transitions (id, tenant_id, asset_evidence_id, state_changed_at, transition, last_reopened_at)
  SELECT d.id, d.tenant_id, d.asset_evidence_id, d.state_changed_at, d.transition, d.last_reopened_at FROM derived d
  ON CONFLICT (id) DO UPDATE SET
    state_changed_at = EXCLUDED.state_changed_at,
    transition = EXCLUDED.transition,
    last_reopened_at = EXCLUDED.last_reopened_at`;
