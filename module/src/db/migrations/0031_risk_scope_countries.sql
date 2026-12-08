CREATE TABLE "organization_countries" (
	"organization_id" uuid NOT NULL,
	"country_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	CONSTRAINT "organization_countries_organization_id_country_id_pk" PRIMARY KEY("organization_id","country_id")
);
--> statement-breakpoint
ALTER TABLE "tef_estimates" DROP CONSTRAINT "tef_estimates_catalogue_read_ck";--> statement-breakpoint
ALTER TABLE "organizations" DROP CONSTRAINT "organizations_country_tenant_fk";
--> statement-breakpoint
ALTER TABLE "tef_estimates" ADD COLUMN "country_iso_alpha3s" text[];--> statement-breakpoint
ALTER TABLE "tef_estimates" ADD COLUMN "read_countries" text[];--> statement-breakpoint
ALTER TABLE "organization_countries" ADD CONSTRAINT "organization_countries_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_countries" ADD CONSTRAINT "organization_countries_organization_tenant_fk" FOREIGN KEY ("organization_id","tenant_id") REFERENCES "public"."organizations"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_countries" ADD CONSTRAINT "organization_countries_country_tenant_fk" FOREIGN KEY ("country_id","tenant_id") REFERENCES "public"."countries"("id","tenant_id") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "organization_countries_country_idx" ON "organization_countries" USING btree ("country_id");--> statement-breakpoint
INSERT INTO "organization_countries" ("organization_id", "country_id", "tenant_id") SELECT "id", "country_id", "tenant_id" FROM "organizations" WHERE "country_id" IS NOT NULL;--> statement-breakpoint
UPDATE "organization_identity_events" SET "field" = 'countryIds', "old_value" = CASE WHEN "old_value" IS NULL THEN NULL ELSE jsonb_build_array("old_value"::jsonb)::text END, "new_value" = CASE WHEN "new_value" IS NULL THEN NULL ELSE jsonb_build_array("new_value"::jsonb)::text END WHERE "field" = 'countryId';--> statement-breakpoint
UPDATE "tef_estimates" SET "country_iso_alpha3s" = CASE WHEN "country_iso_alpha3" IS NULL THEN ARRAY[]::text[] ELSE ARRAY["country_iso_alpha3"] END, "read_countries" = ARRAY["read_country"] WHERE "catalog_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" DROP COLUMN "country_id";--> statement-breakpoint
ALTER TABLE "tef_estimates" DROP COLUMN "country_iso_alpha3";--> statement-breakpoint
ALTER TABLE "tef_estimates" DROP COLUMN "read_country";--> statement-breakpoint
ALTER TABLE "tef_estimates" ADD CONSTRAINT "tef_estimates_catalogue_read_ck" CHECK (("tef_estimates"."catalog_vintage" IS NOT NULL AND "tef_estimates"."catalog_id" IS NULL AND "tef_estimates"."catalog_version" IS NULL) OR (
    "tef_estimates"."catalog_vintage" IS NULL
    AND "tef_estimates"."catalog_id" IS NOT NULL
    AND "tef_estimates"."catalog_version" IS NOT NULL
    AND "tef_estimates"."size_source" IN ('employee_count', 'revenue_band', 'none')
    AND "tef_estimates"."country_iso_alpha3s" IS NOT NULL
    AND "tef_estimates"."read_countries" IS NOT NULL
    AND cardinality("tef_estimates"."read_countries") = greatest(cardinality("tef_estimates"."country_iso_alpha3s"), 1)
    AND "tef_estimates"."read_size_classes" IS NOT NULL
    AND "tef_estimates"."read_size_weights" IS NOT NULL
    AND cardinality("tef_estimates"."read_size_classes") = cardinality("tef_estimates"."read_size_weights")
    AND "tef_estimates"."not_measured" IS NOT NULL
    AND "tef_estimates"."source_ids" IS NOT NULL
  ));--> statement-breakpoint
CREATE TRIGGER organization_countries_notify_data_changed AFTER INSERT OR DELETE OR UPDATE ON public.organization_countries FOR EACH ROW EXECUTE FUNCTION public.notify_data_changed_tenant();
