CREATE TABLE "asset_evidence_source_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"asset_evidence_source_id" uuid NOT NULL,
	"field" text,
	"old_value" text,
	"new_value" text,
	"user_id" uuid,
	"service_account_id" uuid,
	"observed_at" timestamp with time zone NOT NULL,
	"handed_over_from" uuid,
	"created_at" timestamp with time zone DEFAULT statement_timestamp() NOT NULL,
	CONSTRAINT "asset_evidence_source_events_one_actor_ck" CHECK (num_nonnulls("asset_evidence_source_events"."user_id", "asset_evidence_source_events"."service_account_id") = 1),
	CONSTRAINT "asset_evidence_source_events_field_ck" CHECK ("asset_evidence_source_events"."field" IN ('status', 'result', 'reason', 'scope', 'sub_source', 'reads_version', 'installed_version', 'fixed_version', 'fix_available', 'reported_severity', 'severity_level', 'cvss_score', 'remediation', 'tags', 'reporting_product', 'reported_cwe_ids', 'location_port', 'location_protocol', 'location_path', 'location_url', 'source_injector_contract_id', 'scenario_name')),
	CONSTRAINT "asset_evidence_source_events_first_line_ck" CHECK ("asset_evidence_source_events"."field" IS NOT NULL OR ("asset_evidence_source_events"."old_value" IS NULL AND "asset_evidence_source_events"."new_value" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "asset_evidence_source_events" ADD CONSTRAINT "asset_evidence_source_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_evidence_source_events" ADD CONSTRAINT "asset_evidence_source_events_source_fk" FOREIGN KEY ("asset_evidence_source_id","tenant_id") REFERENCES "public"."asset_evidence_sources"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_evidence_source_events_source_idx" ON "asset_evidence_source_events" USING btree ("asset_evidence_source_id","created_at","id");--> statement-breakpoint
CREATE TRIGGER asset_evidence_source_events_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON asset_evidence_source_events
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();
--> statement-breakpoint
-- A hand entry names its author on the observation: the first line of its journal. No other first sender is known.
INSERT INTO asset_evidence_source_events (id, tenant_id, asset_evidence_source_id, user_id, observed_at)
SELECT id, tenant_id, id, created_by, created_at
FROM asset_evidence_sources
WHERE origin = 'manual' AND created_by IS NOT NULL;
