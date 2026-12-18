CREATE TABLE "asset_evidence_source_techniques" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"asset_evidence_source_id" uuid NOT NULL,
	"technique_external_id" text NOT NULL,
	"role" text NOT NULL,
	CONSTRAINT "asset_evidence_source_techniques_uq" UNIQUE("asset_evidence_source_id","technique_external_id","role"),
	CONSTRAINT "asset_evidence_source_techniques_role_ck" CHECK ("asset_evidence_source_techniques"."role" IN ('exploitation', 'primary_impact', 'secondary_impact'))
);
--> statement-breakpoint
ALTER TABLE "asset_evidence_source_events" DROP CONSTRAINT "asset_evidence_source_events_field_ck";--> statement-breakpoint
ALTER TABLE "asset_evidence_source_techniques" ADD CONSTRAINT "asset_evidence_source_techniques_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_evidence_source_techniques" ADD CONSTRAINT "asset_evidence_source_techniques_source_fk" FOREIGN KEY ("asset_evidence_source_id","tenant_id") REFERENCES "public"."asset_evidence_sources"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_evidence_source_techniques_tenant_idx" ON "asset_evidence_source_techniques" USING btree ("tenant_id");--> statement-breakpoint
ALTER TABLE "asset_evidence_source_events" ADD CONSTRAINT "asset_evidence_source_events_field_ck" CHECK ("asset_evidence_source_events"."field" IN ('status', 'result', 'reason', 'scope', 'sub_source', 'reads_version', 'installed_version', 'fixed_version', 'fix_available', 'reported_severity', 'severity_level', 'cvss_score', 'remediation', 'tags', 'reporting_product', 'reported_cwe_ids', 'location_port', 'location_protocol', 'location_path', 'location_url', 'source_injector_contract_id', 'scenario_name', 'software', 'effects', 'techniques'));--> statement-breakpoint
CREATE TRIGGER asset_evidence_source_techniques_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON asset_evidence_source_techniques
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();
