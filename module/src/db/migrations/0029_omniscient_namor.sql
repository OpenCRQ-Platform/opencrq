CREATE TABLE "dependency_resource_types" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"name_folded" text GENERATED ALWAYS AS (fold_text(name)) STORED,
	CONSTRAINT "dependency_resource_types_id_tenant_id_uq" UNIQUE("id","tenant_id"),
	CONSTRAINT "dependency_resource_types_tenant_name_uq" UNIQUE("tenant_id","name_folded")
);
--> statement-breakpoint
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
CREATE TABLE "requirement_loss_driver_activations" (
	"tenant_id" uuid NOT NULL,
	"requirement_id" uuid NOT NULL,
	"loss_driver_id" uuid NOT NULL,
	CONSTRAINT "requirement_loss_driver_activations_pk" PRIMARY KEY("requirement_id","loss_driver_id")
);
--> statement-breakpoint
CREATE TABLE "requirement_targets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"requirement_id" uuid NOT NULL,
	"primary_asset_id" uuid,
	"business_value_category_id" uuid,
	CONSTRAINT "requirement_targets_one_target_ck" CHECK (num_nonnulls("requirement_targets"."primary_asset_id", "requirement_targets"."business_value_category_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "requirements" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"name_folded" text GENERATED ALWAYS AS (fold_text(name)) STORED,
	"description" text,
	"protects_confidentiality" boolean DEFAULT false NOT NULL,
	"protects_integrity" boolean DEFAULT false NOT NULL,
	"protects_availability" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "requirements_id_tenant_id_uq" UNIQUE("id","tenant_id")
);
--> statement-breakpoint
CREATE TABLE "interested_parties" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"name_folded" text GENERATED ALWAYS AS (fold_text(name)) STORED,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "interested_parties_id_tenant_id_uq" UNIQUE("id","tenant_id"),
	CONSTRAINT "interested_parties_organization_name_uq" UNIQUE("organization_id","name_folded")
);
--> statement-breakpoint
CREATE TABLE "requirement_interested_parties" (
	"tenant_id" uuid NOT NULL,
	"requirement_id" uuid NOT NULL,
	"interested_party_id" uuid NOT NULL,
	CONSTRAINT "requirement_interested_parties_pk" PRIMARY KEY("requirement_id","interested_party_id")
);
--> statement-breakpoint
ALTER TABLE "business_value_categories" ADD CONSTRAINT "business_value_categories_id_tenant_id_uq" UNIQUE("id","tenant_id");--> statement-breakpoint
ALTER TABLE "loss_drivers" ADD CONSTRAINT "loss_drivers_id_tenant_id_uq" UNIQUE("id","tenant_id");--> statement-breakpoint
ALTER TABLE "primary_assets" DROP CONSTRAINT "primary_assets_availability_ck";--> statement-breakpoint
ALTER TABLE "primary_assets" DROP CONSTRAINT "primary_assets_integrity_ck";--> statement-breakpoint
ALTER TABLE "primary_assets" DROP CONSTRAINT "primary_assets_confidentiality_ck";--> statement-breakpoint
ALTER TABLE "primary_assets" DROP CONSTRAINT "primary_assets_traceability_ck";--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD COLUMN "derived_availability" text;--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD COLUMN "derived_integrity" text;--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD COLUMN "derived_confidentiality" text;--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD COLUMN "derived_traceability" text;--> statement-breakpoint
ALTER TABLE "primary_to_primary_links" ADD COLUMN "dependency_resource_type_id" uuid;--> statement-breakpoint
ALTER TABLE "dependency_resource_types" ADD CONSTRAINT "dependency_resource_types_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "graph_node_positions" ADD CONSTRAINT "graph_node_positions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_loss_driver_activations" ADD CONSTRAINT "requirement_loss_driver_activations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_loss_driver_activations" ADD CONSTRAINT "requirement_loss_driver_activations_requirement_fk" FOREIGN KEY ("requirement_id","tenant_id") REFERENCES "public"."requirements"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_loss_driver_activations" ADD CONSTRAINT "requirement_loss_driver_activations_loss_driver_fk" FOREIGN KEY ("loss_driver_id","tenant_id") REFERENCES "public"."loss_drivers"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_targets" ADD CONSTRAINT "requirement_targets_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_targets" ADD CONSTRAINT "requirement_targets_requirement_fk" FOREIGN KEY ("requirement_id","tenant_id") REFERENCES "public"."requirements"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_targets" ADD CONSTRAINT "requirement_targets_primary_asset_fk" FOREIGN KEY ("primary_asset_id","tenant_id") REFERENCES "public"."primary_assets"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_targets" ADD CONSTRAINT "requirement_targets_category_fk" FOREIGN KEY ("business_value_category_id","tenant_id") REFERENCES "public"."business_value_categories"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirements" ADD CONSTRAINT "requirements_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirements" ADD CONSTRAINT "requirements_organization_tenant_fk" FOREIGN KEY ("organization_id","tenant_id") REFERENCES "public"."organizations"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interested_parties" ADD CONSTRAINT "interested_parties_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interested_parties" ADD CONSTRAINT "interested_parties_organization_tenant_fk" FOREIGN KEY ("organization_id","tenant_id") REFERENCES "public"."organizations"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_interested_parties" ADD CONSTRAINT "requirement_interested_parties_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_interested_parties" ADD CONSTRAINT "requirement_interested_parties_requirement_fk" FOREIGN KEY ("requirement_id","tenant_id") REFERENCES "public"."requirements"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_interested_parties" ADD CONSTRAINT "requirement_interested_parties_party_fk" FOREIGN KEY ("interested_party_id","tenant_id") REFERENCES "public"."interested_parties"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "requirement_loss_driver_activations_loss_driver_idx" ON "requirement_loss_driver_activations" USING btree ("loss_driver_id");--> statement-breakpoint
CREATE INDEX "requirement_targets_requirement_idx" ON "requirement_targets" USING btree ("requirement_id");--> statement-breakpoint
CREATE UNIQUE INDEX "requirement_targets_primary_asset_uq" ON "requirement_targets" USING btree ("primary_asset_id","requirement_id") WHERE "requirement_targets"."primary_asset_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "requirement_targets_category_uq" ON "requirement_targets" USING btree ("business_value_category_id","requirement_id") WHERE "requirement_targets"."business_value_category_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "requirements_organization_tenant_idx" ON "requirements" USING btree ("organization_id","tenant_id");--> statement-breakpoint
CREATE INDEX "interested_parties_organization_tenant_idx" ON "interested_parties" USING btree ("organization_id","tenant_id");--> statement-breakpoint
CREATE INDEX "requirement_interested_parties_party_idx" ON "requirement_interested_parties" USING btree ("interested_party_id");--> statement-breakpoint
ALTER TABLE "primary_to_primary_links" ADD CONSTRAINT "primary_to_primary_links_resource_type_tenant_fk" FOREIGN KEY ("dependency_resource_type_id","tenant_id") REFERENCES "public"."dependency_resource_types"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "primary_to_primary_links_resource_type_idx" ON "primary_to_primary_links" USING btree ("dependency_resource_type_id","tenant_id") WHERE "primary_to_primary_links"."dependency_resource_type_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "primary_assets" ADD CONSTRAINT "primary_assets_availability_ck" CHECK ("primary_assets"."availability" IN ('not_applicable', 'low', 'medium', 'high', 'very_high'));--> statement-breakpoint
ALTER TABLE "primary_assets" ADD CONSTRAINT "primary_assets_integrity_ck" CHECK ("primary_assets"."integrity" IN ('not_applicable', 'low', 'medium', 'high', 'very_high'));--> statement-breakpoint
ALTER TABLE "primary_assets" ADD CONSTRAINT "primary_assets_confidentiality_ck" CHECK ("primary_assets"."confidentiality" IN ('not_applicable', 'low', 'medium', 'high', 'very_high'));--> statement-breakpoint
ALTER TABLE "primary_assets" ADD CONSTRAINT "primary_assets_traceability_ck" CHECK ("primary_assets"."traceability" IN ('not_applicable', 'low', 'medium', 'high', 'very_high'));--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD CONSTRAINT "primary_asset_reach_derived_availability_ck" CHECK ("primary_asset_reach"."derived_availability" IN ('not_applicable', 'low', 'medium', 'high', 'very_high'));--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD CONSTRAINT "primary_asset_reach_derived_integrity_ck" CHECK ("primary_asset_reach"."derived_integrity" IN ('not_applicable', 'low', 'medium', 'high', 'very_high'));--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD CONSTRAINT "primary_asset_reach_derived_confidentiality_ck" CHECK ("primary_asset_reach"."derived_confidentiality" IN ('not_applicable', 'low', 'medium', 'high', 'very_high'));--> statement-breakpoint
ALTER TABLE "primary_asset_reach" ADD CONSTRAINT "primary_asset_reach_derived_traceability_ck" CHECK ("primary_asset_reach"."derived_traceability" IN ('not_applicable', 'low', 'medium', 'high', 'very_high'));
--> statement-breakpoint
CREATE TRIGGER requirements_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON requirements
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER requirement_targets_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON requirement_targets
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER requirement_loss_driver_activations_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON requirement_loss_driver_activations
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER dependency_resource_types_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON dependency_resource_types
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER graph_node_positions_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON graph_node_positions
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER interested_parties_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON interested_parties
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER requirement_interested_parties_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON requirement_interested_parties
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
INSERT INTO "dependency_resource_types" ("id", "tenant_id", "name")
SELECT gen_random_uuid(), "tenants"."id", CASE WHEN "tenants"."default_locale" = 'fr' THEN "defaults"."name_fr" ELSE "defaults"."name_en" END
FROM "tenants"
CROSS JOIN (VALUES
  ('IT', 'Informatique'),
  ('Supplier', 'Fournisseur'),
  ('Information', 'Information'),
  ('People', 'Personnes'),
  ('Premises', 'Locaux'),
  ('Equipment', 'Équipements'),
  ('Transport', 'Transport'),
  ('Finance', 'Finance')
) AS "defaults" ("name_en", "name_fr")
WHERE NOT EXISTS (SELECT 1 FROM "dependency_resource_types" WHERE "dependency_resource_types"."tenant_id" = "tenants"."id");
