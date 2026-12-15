ALTER TABLE "asset_evidence_sources" ADD COLUMN "severity_level" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "cvss_score" double precision;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "remediation" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "tags" text[];--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "reporting_product" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD CONSTRAINT "asset_evidence_sources_severity_level_ck" CHECK ("asset_evidence_sources"."severity_level" IN ('critical', 'high', 'medium', 'low', 'info'));--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD CONSTRAINT "asset_evidence_sources_cvss_score_ck" CHECK ("asset_evidence_sources"."cvss_score" BETWEEN 0 AND 10);