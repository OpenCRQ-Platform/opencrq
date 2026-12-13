ALTER TABLE "asset_evidence_sources" ADD COLUMN "reported_cwe_ids" text[];--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "installed_version" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "fixed_version" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "fix_available" boolean;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD CONSTRAINT "asset_evidence_sources_reported_cwe_ids_ck" CHECK (cardinality("asset_evidence_sources"."reported_cwe_ids") <= 10);