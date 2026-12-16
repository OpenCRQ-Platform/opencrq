-- Hand-written, kept above the generated statements: takes at once every lock the migration needs.
-- A sync writes a finding then its history and a dismissal writes the history then, through its
-- trigger, the finding, so a lock taken on one table while a writer holds the other can deadlock.
-- A wait shorter than the deadlock check gives both locks up and retries instead. Writers that keep
-- the tables busy past 30 s get a queued wait, which holds or fails on a deadlock, rather than an
-- endless silent loop. The share locks block the writers, whose history trigger would still run the
-- old function and leave the backfill short of their rows, and let every reader through.
DO $$
DECLARE
  previous_lock_timeout text := current_setting('lock_timeout');
  retry_until timestamptz := clock_timestamp() + interval '30 seconds';
BEGIN
  WHILE clock_timestamp() < retry_until LOOP
    BEGIN
      PERFORM set_config(
        'lock_timeout',
        greatest(1, (extract(epoch from current_setting('deadlock_timeout')::interval) * 1000 / 5)::int) || 'ms',
        true
      );
      LOCK TABLE tenants IN SHARE ROW EXCLUSIVE MODE;
      LOCK TABLE asset_evidence IN SHARE ROW EXCLUSIVE MODE;
      LOCK TABLE asset_evidence_history IN SHARE MODE;
      PERFORM set_config('lock_timeout', previous_lock_timeout, true);
      RETURN;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM pg_sleep(0.05 + random() * 0.2);
    END;
  END LOOP;
  RAISE WARNING 'Writers kept the finding tables locked for 30 s: waiting for them to take the migration locks';
  PERFORM set_config('lock_timeout', previous_lock_timeout, true);
  LOCK TABLE tenants IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE asset_evidence IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE asset_evidence_history IN SHARE MODE;
END
$$;
--> statement-breakpoint
CREATE TABLE "asset_evidence_transitions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"asset_evidence_id" uuid NOT NULL,
	"state_changed_at" timestamp with time zone NOT NULL,
	"transition" text NOT NULL,
	"last_reopened_at" timestamp with time zone,
	CONSTRAINT "asset_evidence_transitions_transition_chk" CHECK ("asset_evidence_transitions"."transition" IN ('closed', 'reopened'))
);
--> statement-breakpoint
ALTER TABLE "asset_evidence_transitions" ADD CONSTRAINT "asset_evidence_transitions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_evidence_transitions" ADD CONSTRAINT "asset_evidence_transitions_evidence_tenant_fk" FOREIGN KEY ("asset_evidence_id","tenant_id") REFERENCES "public"."asset_evidence"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_evidence_transitions_tenant_evidence_idx" ON "asset_evidence_transitions" USING btree ("tenant_id","asset_evidence_id");--> statement-breakpoint
CREATE INDEX "asset_evidence_transitions_tenant_changed_idx" ON "asset_evidence_transitions" USING btree ("tenant_id","state_changed_at","transition","asset_evidence_id","last_reopened_at");--> statement-breakpoint
-- Hand-written from here on: drizzle-kit generates no function and no trigger.
CREATE OR REPLACE FUNCTION public.asset_evidence_history_transitions(history public.asset_evidence_history[])
 RETURNS TABLE(id uuid, state_changed_at timestamp with time zone, transition text, last_reopened_at timestamp with time zone)
 LANGUAGE plpgsql
 IMMUTABLE
 ROWS 1
AS $function$
DECLARE
  current_row asset_evidence_history;
  previous_state text;
  latest_reopened_at timestamp with time zone;
BEGIN
  FOR current_row IN SELECT h.* FROM unnest(history) h ORDER BY h.state_changed_at, h.id LOOP
    IF current_row.state = 'dismissed' AND previous_state IS DISTINCT FROM 'dismissed' THEN
      id := current_row.id;
      state_changed_at := current_row.state_changed_at;
      transition := 'closed';
      last_reopened_at := latest_reopened_at;
      RETURN NEXT;
    ELSIF current_row.state <> 'dismissed' AND previous_state = 'dismissed' THEN
      latest_reopened_at := current_row.state_changed_at;
      id := current_row.id;
      state_changed_at := current_row.state_changed_at;
      transition := 'reopened';
      last_reopened_at := NULL;
      RETURN NEXT;
    END IF;
    previous_state := current_row.state;
  END LOOP;
END
$function$;
--> statement-breakpoint
-- A table function is estimated at 1000 rows a call, which makes the planner hash-join the whole of the
-- table a trigger statement looks its rows up in. Each of these returns one or two rows a finding.
ALTER FUNCTION public.asset_evidence_derived_state(public.asset_evidence_history[]) ROWS 1;
--> statement-breakpoint
INSERT INTO asset_evidence_transitions (id, tenant_id, asset_evidence_id, state_changed_at, transition, last_reopened_at)
SELECT d.id, f.tenant_id, f.asset_evidence_id, d.state_changed_at, d.transition, d.last_reopened_at
FROM (
  SELECT h.tenant_id, h.asset_evidence_id, array_agg(h ORDER BY h.state_changed_at, h.id) AS history
  FROM asset_evidence_history h
  GROUP BY h.tenant_id, h.asset_evidence_id
) f
CROSS JOIN LATERAL asset_evidence_history_transitions(f.history) d;
--> statement-breakpoint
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
  -- One statement from here: each touched finding's history is read once, for the stored state and for
  -- the transitions, which write only what differs. A row whose values change is upserted and never
  -- deleted then inserted under one key.
  WITH histories AS MATERIALIZED (
    SELECT t.tenant_id, t.asset_evidence_id, (
      SELECT array_agg(h ORDER BY h.state_changed_at, h.id)
      FROM asset_evidence_history h
      WHERE h.tenant_id = t.tenant_id AND h.asset_evidence_id = t.asset_evidence_id
    ) AS history
    FROM (SELECT DISTINCT tenant_id, asset_evidence_id FROM touched_rows) t
  ), updated_state AS (
    UPDATE asset_evidence e SET
      current_state = coalesce(d.state, 'applicable'),
      current_state_changed_at = coalesce(d.state_changed_at, e.created_at),
      current_state_since = coalesce(d.entered_at, e.created_at)
    FROM histories t
    CROSS JOIN LATERAL asset_evidence_derived_state(t.history) d
    WHERE e.id = t.asset_evidence_id AND e.tenant_id = t.tenant_id
      AND (e.current_state, e.current_state_changed_at, e.current_state_since) IS DISTINCT FROM (
        coalesce(d.state, 'applicable'),
        coalesce(d.state_changed_at, e.created_at),
        coalesce(d.entered_at, e.created_at)
      )
  ), derived AS MATERIALIZED (
    SELECT t.tenant_id, t.asset_evidence_id, d.id, d.state_changed_at, d.transition, d.last_reopened_at
    FROM histories t
    CROSS JOIN LATERAL asset_evidence_history_transitions(t.history) d
  ), removed AS (
    DELETE FROM asset_evidence_transitions x
    USING histories t
    WHERE x.tenant_id = t.tenant_id AND x.asset_evidence_id = t.asset_evidence_id
      AND NOT EXISTS (SELECT 1 FROM derived d WHERE d.id = x.id)
  )
  INSERT INTO asset_evidence_transitions (id, tenant_id, asset_evidence_id, state_changed_at, transition, last_reopened_at)
  SELECT d.id, d.tenant_id, d.asset_evidence_id, d.state_changed_at, d.transition, d.last_reopened_at
  FROM derived d
  WHERE NOT EXISTS (
    SELECT 1 FROM asset_evidence_transitions s
    WHERE s.id = d.id
      AND (s.state_changed_at, s.transition, s.last_reopened_at) IS NOT DISTINCT FROM (d.state_changed_at, d.transition, d.last_reopened_at)
  )
  ON CONFLICT (id) DO UPDATE SET
    state_changed_at = EXCLUDED.state_changed_at,
    transition = EXCLUDED.transition,
    last_reopened_at = EXCLUDED.last_reopened_at;
  RETURN NULL;
END
$function$;
--> statement-breakpoint
CREATE TRIGGER asset_evidence_transitions_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON asset_evidence_transitions
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();
