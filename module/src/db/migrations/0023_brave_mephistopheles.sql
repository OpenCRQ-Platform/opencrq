CREATE TABLE "graph_node_positions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"surface" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"node_id" text NOT NULL,
	"x" integer NOT NULL,
	"y" integer NOT NULL,
	CONSTRAINT "graph_node_positions_node_uq" UNIQUE("tenant_id","surface","subject_id","node_id")
);
--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD COLUMN "derived_availability" text;--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD COLUMN "derived_integrity" text;--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD COLUMN "derived_confidentiality" text;--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD COLUMN "derived_traceability" text;--> statement-breakpoint
ALTER TABLE "graph_node_positions" ADD CONSTRAINT "graph_node_positions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD CONSTRAINT "primary_asset_reach_derived_availability_ck" CHECK ("primary_asset_reach"."derived_availability" IN ('not_applicable', 'low', 'medium', 'high', 'very_high'));--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD CONSTRAINT "primary_asset_reach_derived_integrity_ck" CHECK ("primary_asset_reach"."derived_integrity" IN ('not_applicable', 'low', 'medium', 'high', 'very_high'));--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD CONSTRAINT "primary_asset_reach_derived_confidentiality_ck" CHECK ("primary_asset_reach"."derived_confidentiality" IN ('not_applicable', 'low', 'medium', 'high', 'very_high'));--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD CONSTRAINT "primary_asset_reach_derived_traceability_ck" CHECK ("primary_asset_reach"."derived_traceability" IN ('not_applicable', 'low', 'medium', 'high', 'very_high'));--> statement-breakpoint
CREATE TRIGGER graph_node_positions_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON graph_node_positions
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();
