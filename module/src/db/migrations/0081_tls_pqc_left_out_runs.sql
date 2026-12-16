ALTER TABLE "openaev_sync_streams" ADD COLUMN "left_out_inject_ids" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "openaev_sync_streams" ADD COLUMN "refused_asset_ids" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "openaev_sync_streams" ADD COLUMN "inventory_asked_at" timestamp with time zone;