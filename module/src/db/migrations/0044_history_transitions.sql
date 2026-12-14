ALTER TABLE "asset_evidence_history" ADD COLUMN "transition" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_history" ADD COLUMN "last_reopened_at" timestamp with time zone;--> statement-breakpoint
-- The two derived columns rewrite rows the insert or delete already rang for, so their update rings nothing.
DROP TRIGGER asset_evidence_history_notify_data_changed ON asset_evidence_history;--> statement-breakpoint
CREATE TRIGGER asset_evidence_history_notify_data_changed
  AFTER INSERT OR DELETE OR UPDATE OF id, tenant_id, asset_evidence_id, state_changed_at, observed_at, state, reason, dismissal_type, dismissal_reason_code, changed_by_user_id, origin
  ON asset_evidence_history
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
UPDATE asset_evidence_history h SET transition = d.transition, last_reopened_at = d.last_reopened_at
FROM (
  SELECT s.row_id, s.transition,
    CASE WHEN s.transition = 'closed' THEN
      max(CASE WHEN s.transition = 'reopened' THEN s.state_changed_at END)
        OVER (PARTITION BY s.asset_evidence_id ORDER BY s.state_changed_at, s.id)
    END AS last_reopened_at
  FROM (
    SELECT h2.ctid AS row_id, h2.id, h2.asset_evidence_id, h2.state_changed_at,
      CASE
        WHEN h2.state = 'dismissed' AND lag(h2.state) OVER w IS DISTINCT FROM 'dismissed' THEN 'closed'
        WHEN h2.state <> 'dismissed' AND lag(h2.state) OVER w = 'dismissed' THEN 'reopened'
      END AS transition
    FROM asset_evidence_history h2
    WINDOW w AS (PARTITION BY h2.asset_evidence_id ORDER BY h2.state_changed_at, h2.id)
  ) s
) d
WHERE h.ctid = d.row_id AND d.transition IS NOT NULL;--> statement-breakpoint
CREATE INDEX "asset_evidence_history_transition_idx" ON "asset_evidence_history" USING btree ("tenant_id","transition","state_changed_at","asset_evidence_id","last_reopened_at") WHERE "asset_evidence_history"."transition" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_evidence_history" ADD CONSTRAINT "asset_evidence_history_transition_chk" CHECK ("asset_evidence_history"."transition" IN ('closed', 'reopened'));--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.asset_evidence_history_refresh_state()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  -- Taken in a statement of its own, in id order: a statement that waits for a row lock re-checks the
  -- row but not the log it already read, so the derivation below has to start after the wait to see
  -- the row a concurrent writer committed.
  PERFORM 1 FROM asset_evidence e
  WHERE (e.tenant_id, e.id) IN (SELECT tenant_id, asset_evidence_id FROM touched_rows)
  ORDER BY e.id
  FOR NO KEY UPDATE;
  UPDATE asset_evidence e SET
    current_state = coalesce(d.state, 'applicable'),
    current_state_changed_at = coalesce(d.state_changed_at, e.created_at),
    current_state_since = coalesce(d.entered_at, e.created_at)
  FROM (SELECT DISTINCT tenant_id, asset_evidence_id FROM touched_rows) t
  CROSS JOIN LATERAL asset_evidence_derived_state((
    SELECT array_agg(h ORDER BY h.state_changed_at, h.id)
    FROM asset_evidence_history h
    WHERE h.tenant_id = t.tenant_id AND h.asset_evidence_id = t.asset_evidence_id
  )) d
  WHERE e.id = t.asset_evidence_id AND e.tenant_id = t.tenant_id
    AND (e.current_state, e.current_state_changed_at, e.current_state_since) IS DISTINCT FROM (
      coalesce(d.state, 'applicable'),
      coalesce(d.state_changed_at, e.created_at),
      coalesce(d.entered_at, e.created_at)
    );
  -- Only the rows whose values differ are written: an append of rows in order writes the new ones alone.
  UPDATE asset_evidence_history h SET transition = d.transition, last_reopened_at = d.last_reopened_at
  FROM (
    SELECT s.row_id, s.transition,
      CASE WHEN s.transition = 'closed' THEN
        max(CASE WHEN s.transition = 'reopened' THEN s.state_changed_at END)
          OVER (PARTITION BY s.asset_evidence_id ORDER BY s.state_changed_at, s.id)
      END AS last_reopened_at
    FROM (
      SELECT h2.ctid AS row_id, h2.id, h2.asset_evidence_id, h2.state_changed_at,
        CASE
          WHEN h2.state = 'dismissed' AND lag(h2.state) OVER w IS DISTINCT FROM 'dismissed' THEN 'closed'
          WHEN h2.state <> 'dismissed' AND lag(h2.state) OVER w = 'dismissed' THEN 'reopened'
        END AS transition
      FROM asset_evidence_history h2
      JOIN (SELECT DISTINCT tenant_id, asset_evidence_id FROM touched_rows) t
        ON h2.tenant_id = t.tenant_id AND h2.asset_evidence_id = t.asset_evidence_id
      WINDOW w AS (PARTITION BY h2.asset_evidence_id ORDER BY h2.state_changed_at, h2.id)
    ) s
  ) d
  WHERE h.ctid = d.row_id
    AND (h.transition, h.last_reopened_at) IS DISTINCT FROM (d.transition, d.last_reopened_at);
  RETURN NULL;
END
$function$;
