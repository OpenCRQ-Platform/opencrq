ALTER TABLE "asset_evidence" ADD COLUMN "current_state_origin" text;--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD COLUMN "reappearance_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
DROP FUNCTION public.asset_evidence_derived_state(public.asset_evidence_history[]);--> statement-breakpoint
CREATE FUNCTION public.asset_evidence_derived_state(history public.asset_evidence_history[])
 RETURNS TABLE(state text, state_changed_at timestamp with time zone, entered_at timestamp with time zone, origin text, reappearances integer)
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
DECLARE
  current_row asset_evidence_history;
  previous_row asset_evidence_history;
BEGIN
  reappearances := 0;
  FOR current_row IN SELECT h.* FROM unnest(history) h ORDER BY h.state_changed_at, h.id LOOP
    IF previous_row.id IS NULL OR previous_row.state <> current_row.state THEN
      entered_at := asset_evidence_history_entered_at(current_row.observed_at, current_row.state_changed_at, previous_row.state_changed_at);
    END IF;
    IF current_row.origin = 'exposed' AND previous_row.origin IN ('not_exposed', 'no_longer_reported') THEN
      reappearances := reappearances + 1;
    END IF;
    previous_row := current_row;
  END LOOP;
  state := previous_row.state;
  state_changed_at := previous_row.state_changed_at;
  origin := previous_row.origin;
  RETURN NEXT;
END
$function$;--> statement-breakpoint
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
    current_state_since = coalesce(d.entered_at, e.created_at),
    current_state_origin = d.origin,
    reappearance_count = coalesce(d.reappearances, 0)
  FROM (SELECT DISTINCT tenant_id, asset_evidence_id FROM touched_rows) t
  CROSS JOIN LATERAL asset_evidence_derived_state((
    SELECT array_agg(h ORDER BY h.state_changed_at, h.id)
    FROM asset_evidence_history h
    WHERE h.tenant_id = t.tenant_id AND h.asset_evidence_id = t.asset_evidence_id
  )) d
  WHERE e.id = t.asset_evidence_id AND e.tenant_id = t.tenant_id
    AND (e.current_state, e.current_state_changed_at, e.current_state_since, e.current_state_origin, e.reappearance_count) IS DISTINCT FROM (
      coalesce(d.state, 'applicable'),
      coalesce(d.state_changed_at, e.created_at),
      coalesce(d.entered_at, e.created_at),
      d.origin,
      coalesce(d.reappearances, 0)
    );
  RETURN NULL;
END
$function$;--> statement-breakpoint
UPDATE asset_evidence e SET
  current_state_origin = d.origin,
  reappearance_count = coalesce(d.reappearances, 0)
FROM asset_evidence t
CROSS JOIN LATERAL asset_evidence_derived_state((
  SELECT array_agg(h ORDER BY h.state_changed_at, h.id)
  FROM asset_evidence_history h
  WHERE h.tenant_id = t.tenant_id AND h.asset_evidence_id = t.id
)) d
WHERE e.id = t.id
  AND (d.origin IS NOT NULL OR coalesce(d.reappearances, 0) <> 0);
