CREATE TABLE "finding_definition_descriptions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"definition_id" uuid NOT NULL,
	"source" text NOT NULL,
	"sub_source" text,
	"description" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finding_definition_descriptions_uq" UNIQUE NULLS NOT DISTINCT("definition_id","source","sub_source"),
	CONSTRAINT "finding_definition_descriptions_description_ck" CHECK (char_length("finding_definition_descriptions"."description") <= 4096)
);
--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "reported_description" text;--> statement-breakpoint
ALTER TABLE "finding_definition_descriptions" ADD CONSTRAINT "finding_definition_descriptions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_definition_descriptions" ADD CONSTRAINT "finding_definition_descriptions_definition_fk" FOREIGN KEY ("definition_id","tenant_id") REFERENCES "public"."finding_definitions"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD CONSTRAINT "asset_evidence_sources_reported_description_ck" CHECK (char_length("asset_evidence_sources"."reported_description") <= 4096);
--> statement-breakpoint
CREATE TRIGGER finding_definition_descriptions_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON finding_definition_descriptions
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();
