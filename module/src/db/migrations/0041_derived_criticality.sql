ALTER TABLE "primary_asset_reach" ADD COLUMN "derived_availability" text;--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD COLUMN "derived_integrity" text;--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD COLUMN "derived_confidentiality" text;--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD COLUMN "derived_traceability" text;--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD CONSTRAINT "primary_asset_reach_derived_availability_ck" CHECK ("primary_asset_reach"."derived_availability" IN ('not_applicable', 'low', 'medium', 'high', 'very_high'));--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD CONSTRAINT "primary_asset_reach_derived_integrity_ck" CHECK ("primary_asset_reach"."derived_integrity" IN ('not_applicable', 'low', 'medium', 'high', 'very_high'));--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD CONSTRAINT "primary_asset_reach_derived_confidentiality_ck" CHECK ("primary_asset_reach"."derived_confidentiality" IN ('not_applicable', 'low', 'medium', 'high', 'very_high'));--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD CONSTRAINT "primary_asset_reach_derived_traceability_ck" CHECK ("primary_asset_reach"."derived_traceability" IN ('not_applicable', 'low', 'medium', 'high', 'very_high'));