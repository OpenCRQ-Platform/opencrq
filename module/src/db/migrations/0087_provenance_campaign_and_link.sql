CREATE TABLE "openaev_check_runs" (
	"tenant_id" uuid NOT NULL,
	"connector_id" uuid NOT NULL,
	"supporting_asset_id" uuid NOT NULL,
	"inject_id" text,
	"simulation_id" text,
	CONSTRAINT "openaev_check_runs_uq" UNIQUE NULLS NOT DISTINCT("connector_id","supporting_asset_id","inject_id","simulation_id")
);--> statement-breakpoint
CREATE TABLE "openaev_pending_links" (
	"asset_evidence_source_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"connector_id" uuid NOT NULL,
	"openaev_tenant_id" text,
	"inject_id" text,
	"simulation_id" text,
	"finding_id" text,
	"findings_tab" boolean NOT NULL
);--> statement-breakpoint
ALTER TABLE "openaev_check_runs" ADD CONSTRAINT "openaev_check_runs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openaev_check_runs" ADD CONSTRAINT "openaev_check_runs_connector_id_integration_settings_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."integration_settings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openaev_check_runs" ADD CONSTRAINT "openaev_check_runs_supporting_asset_tenant_fk" FOREIGN KEY ("supporting_asset_id","tenant_id") REFERENCES "public"."supporting_assets"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openaev_pending_links" ADD CONSTRAINT "openaev_pending_links_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openaev_pending_links" ADD CONSTRAINT "openaev_pending_links_connector_id_integration_settings_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."integration_settings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "openaev_check_runs_tenant_inject_idx" ON "openaev_check_runs" USING btree ("tenant_id","inject_id") WHERE "openaev_check_runs"."inject_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "openaev_check_runs_tenant_simulation_idx" ON "openaev_check_runs" USING btree ("tenant_id","simulation_id","supporting_asset_id") WHERE "openaev_check_runs"."simulation_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "openaev_check_runs_asset_idx" ON "openaev_check_runs" USING btree ("supporting_asset_id","tenant_id");--> statement-breakpoint
CREATE INDEX "openaev_pending_links_connector_idx" ON "openaev_pending_links" USING btree ("connector_id");--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "link" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "campaign_id" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "campaign_name" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_verdicts" ADD COLUMN "campaign_id" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" DISABLE TRIGGER "asset_evidence_sources_notify_data_changed";--> statement-breakpoint
ALTER TABLE "asset_evidence_verdicts" DISABLE TRIGGER "asset_evidence_verdicts_notify_data_changed";--> statement-breakpoint
UPDATE "asset_evidence_sources" s
SET "campaign_name" = s."scenario_name",
  "campaign_id" = CASE WHEN e."mitre_technique_id" IS NOT NULL AND s."scope" <> '' THEN s."scope" END,
  "scope" = CASE WHEN e."mitre_technique_id" IS NOT NULL THEN '' ELSE s."scope" END
FROM "asset_evidence" e
WHERE e."id" = s."asset_evidence_id"
  AND (s."scenario_name" IS NOT NULL OR (e."mitre_technique_id" IS NOT NULL AND s."scope" <> ''));--> statement-breakpoint
UPDATE "asset_evidence_verdicts" v
SET "campaign_id" = s."campaign_id"
FROM "asset_evidence_sources" s
WHERE s."asset_evidence_id" = v."asset_evidence_id"
  AND s."connector_id" IS NOT DISTINCT FROM v."connector_id"
  AND s."source_finding_id" IS NOT DISTINCT FROM v."source_finding_id"
  AND s."campaign_id" IS NOT NULL;--> statement-breakpoint
UPDATE "asset_evidence_sources" s
SET "link" = 'https://security.microsoft.com/vulnerabilities/vulnerability/' || c."cve_id" || '/overview'
FROM "asset_evidence" e, "cve" c
WHERE e."id" = s."asset_evidence_id" AND c."id" = e."cve_id"
  AND s."source" = 'microsoft_graph';--> statement-breakpoint
UPDATE "asset_evidence_sources"
SET "link" = "external_reference"
WHERE "external_reference" IS NOT NULL AND "source" NOT IN ('openaev', 'microsoft_graph');--> statement-breakpoint
INSERT INTO "openaev_pending_links" ("asset_evidence_source_id", "tenant_id", "connector_id", "openaev_tenant_id", "inject_id", "simulation_id", "finding_id", "findings_tab")
SELECT s."id", s."tenant_id", s."connector_id",
  (SELECT a."openaev_tenant_id" FROM "supporting_asset_sources" src
    JOIN "openaev_assets" a ON a."connector_id" = src."connector_id" AND a."source_asset_id" = src."source_asset_id"
    WHERE src."supporting_asset_id" = e."supporting_asset_id" AND src."connector_id" = s."connector_id"
    ORDER BY src."first_seen_at", src."id" LIMIT 1),
  CASE WHEN e."cve_id" IS NULL AND e."misconfiguration_check" IS DISTINCT FROM 'openaev-weakness' THEN s."inject_id" END,
  CASE WHEN e."cve_id" IS NULL AND e."misconfiguration_check" IS DISTINCT FROM 'openaev-weakness' THEN s."run_id" END,
  CASE WHEN e."cve_id" IS NOT NULL OR e."misconfiguration_check" = 'openaev-weakness' THEN s."external_reference" END,
  e."mitre_technique_id" IS NOT NULL
FROM "asset_evidence_sources" s
JOIN "asset_evidence" e ON e."id" = s."asset_evidence_id"
WHERE s."source" = 'openaev' AND s."connector_id" IS NOT NULL
  AND CASE WHEN e."cve_id" IS NOT NULL OR e."misconfiguration_check" = 'openaev-weakness'
    THEN s."external_reference" IS NOT NULL
    ELSE s."inject_id" IS NOT NULL OR s."run_id" IS NOT NULL END;--> statement-breakpoint
INSERT INTO "openaev_check_runs" ("tenant_id", "connector_id", "supporting_asset_id", "inject_id", "simulation_id")
SELECT DISTINCT v."tenant_id", v."connector_id", e."supporting_asset_id", v."source_inject_id", v."source_simulation_id"
FROM "asset_evidence_verdicts" v
JOIN "asset_evidence" e ON e."id" = v."asset_evidence_id"
WHERE e."misconfiguration_check" IS NOT NULL AND v."connector_id" IS NOT NULL
  AND (v."source_inject_id" IS NOT NULL OR v."source_simulation_id" IS NOT NULL)
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "asset_evidence_source_events" SET "field" = 'campaign_name' WHERE "field" = 'scenario_name';--> statement-breakpoint
DELETE FROM "asset_evidence_source_events" WHERE "field" IN ('reporting_product', 'source_injector_contract_id');--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" DROP CONSTRAINT "asset_evidence_sources_uq";--> statement-breakpoint
ALTER TABLE "asset_evidence_source_events" DROP CONSTRAINT "asset_evidence_source_events_field_ck";--> statement-breakpoint
DROP INDEX "asset_evidence_verdicts_simulation_idx";--> statement-breakpoint
DROP INDEX "asset_evidence_verdicts_inject_idx";--> statement-breakpoint
ALTER TABLE "asset_evidence" DROP COLUMN "source_simulation_id";--> statement-breakpoint
ALTER TABLE "asset_evidence" DROP COLUMN "source_inject_id";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" DROP COLUMN "external_reference";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" DROP COLUMN "source_injector_contract_id";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" DROP COLUMN "scenario_name";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" DROP COLUMN "run_id";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" DROP COLUMN "run_name";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" DROP COLUMN "inject_id";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" DROP COLUMN "reporting_product";--> statement-breakpoint
ALTER TABLE "asset_evidence_verdicts" DROP COLUMN "source_simulation_id";--> statement-breakpoint
ALTER TABLE "asset_evidence_verdicts" DROP COLUMN "source_inject_id";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD CONSTRAINT "asset_evidence_sources_uq" UNIQUE NULLS NOT DISTINCT("asset_evidence_id","connector_id","source_finding_id","campaign_id");--> statement-breakpoint
ALTER TABLE "asset_evidence_source_events" ADD CONSTRAINT "asset_evidence_source_events_field_ck" CHECK ("asset_evidence_source_events"."field" IN ('status', 'result', 'reason', 'scope', 'sub_source', 'reads_version', 'installed_version', 'fixed_version', 'fix_available', 'reported_severity', 'severity_level', 'cvss_score', 'remediation', 'tags', 'reported_cwe_ids', 'location_port', 'location_protocol', 'location_path', 'location_url', 'campaign_name', 'software', 'effects'));--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ENABLE TRIGGER "asset_evidence_sources_notify_data_changed";--> statement-breakpoint
ALTER TABLE "asset_evidence_verdicts" ENABLE TRIGGER "asset_evidence_verdicts_notify_data_changed";--> statement-breakpoint
CREATE TRIGGER openaev_check_runs_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON openaev_check_runs
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER openaev_pending_links_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON openaev_pending_links
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();
