ALTER TABLE "asset_evidence_sources" ADD COLUMN "origin" text DEFAULT 'connector' NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "pushed_source" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "reads_version" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "withdrawn_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD CONSTRAINT "asset_evidence_sources_origin_ck" CHECK ("asset_evidence_sources"."origin" IN ('connector', 'xtm_one'));--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD CONSTRAINT "asset_evidence_sources_pushed_ck" CHECK ("asset_evidence_sources"."origin" = 'connector' OR "asset_evidence_sources"."connector_id" IS NULL);