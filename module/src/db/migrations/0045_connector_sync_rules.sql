CREATE TABLE "connector_sync_rule_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"connector_id" uuid NOT NULL,
	"finding_type" text NOT NULL,
	"user_id" uuid,
	"service_account_id" uuid,
	"old_enabled" boolean NOT NULL,
	"old_scanners" text[],
	"new_enabled" boolean NOT NULL,
	"new_scanners" text[],
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "connector_sync_rule_events_one_actor_ck" CHECK (NOT ("connector_sync_rule_events"."user_id" IS NOT NULL AND "connector_sync_rule_events"."service_account_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "connector_sync_rules" (
	"tenant_id" uuid NOT NULL,
	"connector_id" uuid NOT NULL,
	"finding_type" text NOT NULL,
	"enabled" boolean NOT NULL,
	"scanners" text[],
	"changed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "connector_sync_rules_pk" PRIMARY KEY("connector_id","finding_type")
);
--> statement-breakpoint
CREATE TABLE "connector_sync_scanners" (
	"tenant_id" uuid NOT NULL,
	"connector_id" uuid NOT NULL,
	"finding_type" text NOT NULL,
	"scanner" text NOT NULL,
	CONSTRAINT "connector_sync_scanners_pk" PRIMARY KEY("connector_id","finding_type","scanner")
);
--> statement-breakpoint
ALTER TABLE "job_step_counts" ALTER COLUMN "removed" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "job_step_counts" ADD COLUMN "left_out" integer;--> statement-breakpoint
ALTER TABLE "integration_settings" ADD CONSTRAINT "integration_settings_id_tenant_id_uq" UNIQUE("id","tenant_id");--> statement-breakpoint
ALTER TABLE "connector_sync_rule_events" ADD CONSTRAINT "connector_sync_rule_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connector_sync_rule_events" ADD CONSTRAINT "connector_sync_rule_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connector_sync_rule_events" ADD CONSTRAINT "connector_sync_rule_events_connector_fk" FOREIGN KEY ("connector_id","tenant_id") REFERENCES "public"."integration_settings"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connector_sync_rule_events" ADD CONSTRAINT "connector_sync_rule_events_service_account_fk" FOREIGN KEY ("service_account_id","tenant_id") REFERENCES "public"."service_accounts"("id","tenant_id") ON DELETE SET NULL ("service_account_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connector_sync_rules" ADD CONSTRAINT "connector_sync_rules_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connector_sync_rules" ADD CONSTRAINT "connector_sync_rules_connector_fk" FOREIGN KEY ("connector_id","tenant_id") REFERENCES "public"."integration_settings"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connector_sync_scanners" ADD CONSTRAINT "connector_sync_scanners_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connector_sync_scanners" ADD CONSTRAINT "connector_sync_scanners_connector_fk" FOREIGN KEY ("connector_id","tenant_id") REFERENCES "public"."integration_settings"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connector_sync_rule_events_connector_date_idx" ON "connector_sync_rule_events" USING btree ("connector_id","created_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
-- Hand-written from here on: drizzle-kit generates no function and no trigger.
CREATE TRIGGER connector_sync_rules_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON connector_sync_rules
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();
--> statement-breakpoint
CREATE TRIGGER connector_sync_rule_events_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON connector_sync_rule_events
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();
--> statement-breakpoint
CREATE TRIGGER connector_sync_scanners_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON connector_sync_scanners
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();
--> statement-breakpoint
-- A finding a synchronization rule leaves out is neither fixed by it nor reopened when it comes back:
-- its `left_out` rows are passed over. No row carries that origin yet, so nothing is to backfill.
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
    CONTINUE WHEN current_row.origin = 'left_out';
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
