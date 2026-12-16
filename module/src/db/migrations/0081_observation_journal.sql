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
	CONSTRAINT "asset_evidence_source_events_sender_line_ck" CHECK ("asset_evidence_source_events"."field" IS NOT NULL OR ("asset_evidence_source_events"."old_value" IS NULL AND "asset_evidence_source_events"."new_value" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "asset_evidence_source_events" ADD CONSTRAINT "asset_evidence_source_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_evidence_source_events" ADD CONSTRAINT "asset_evidence_source_events_source_fk" FOREIGN KEY ("asset_evidence_source_id","tenant_id") REFERENCES "public"."asset_evidence_sources"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_evidence_source_events_source_idx" ON "asset_evidence_source_events" USING btree ("asset_evidence_source_id","created_at","id");--> statement-breakpoint
CREATE TRIGGER asset_evidence_source_events_notify_data_changed
  AFTER INSERT ON asset_evidence_source_events
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION notify_data_changed_tenant_statement();--> statement-breakpoint
CREATE TRIGGER asset_evidence_source_events_notify_data_changed_update
  AFTER UPDATE ON asset_evidence_source_events
  REFERENCING NEW TABLE AS new_rows OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION notify_data_changed_tenant_statement();--> statement-breakpoint
CREATE TRIGGER asset_evidence_source_events_notify_data_changed_delete
  AFTER DELETE ON asset_evidence_source_events
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT EXECUTE FUNCTION notify_data_changed_tenant_statement();--> statement-breakpoint
-- A hand entry's first line names who entered it, read from its finding's first entry row as
-- `isEntryRow` reads one: `created_by` names whoever sent its latest message, its closer once closed.
-- An entry whose row names nobody gets no line rather than a wrong one.
INSERT INTO asset_evidence_source_events (id, tenant_id, asset_evidence_source_id, user_id, observed_at)
SELECT m.id, m.tenant_id, m.id, entry.changed_by_user_id, coalesce(entry.observed_at, entry.state_changed_at)
FROM asset_evidence_sources m
CROSS JOIN LATERAL (
  SELECT h.changed_by_user_id, h.observed_at, h.state_changed_at
  FROM asset_evidence_history h
  WHERE h.tenant_id = m.tenant_id AND h.asset_evidence_id = m.asset_evidence_id
    AND (h.origin = 'entered' OR (h.origin = 'user' AND h.state = 'applicable' AND NOT EXISTS (
      SELECT 1 FROM asset_evidence_history earlier
      WHERE earlier.tenant_id = h.tenant_id AND earlier.asset_evidence_id = h.asset_evidence_id
        AND (earlier.state_changed_at, earlier.id) < (h.state_changed_at, h.id)
    )))
  ORDER BY h.state_changed_at, h.id
  LIMIT 1
) entry
WHERE m.origin = 'manual' AND entry.changed_by_user_id IS NOT NULL;
