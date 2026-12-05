CREATE TABLE "supplier_endpoints" (
	"tenant_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"supporting_asset_id" uuid NOT NULL,
	CONSTRAINT "supplier_endpoints_pk" PRIMARY KEY("tenant_id","supplier_id","supporting_asset_id")
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"name_folded" text GENERATED ALWAYS AS (fold_text(name)) STORED,
	"description" text,
	"opencti_organization_stix_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suppliers_id_tenant_id_uq" UNIQUE("id","tenant_id")
);
--> statement-breakpoint
ALTER TABLE "supplier_endpoints" ADD CONSTRAINT "supplier_endpoints_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_endpoints" ADD CONSTRAINT "supplier_endpoints_supplier_fk" FOREIGN KEY ("supplier_id","tenant_id") REFERENCES "public"."suppliers"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_endpoints" ADD CONSTRAINT "supplier_endpoints_supporting_asset_fk" FOREIGN KEY ("supporting_asset_id","tenant_id") REFERENCES "public"."supporting_assets"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "supplier_endpoints_supporting_asset_idx" ON "supplier_endpoints" USING btree ("supporting_asset_id","tenant_id");--> statement-breakpoint
CREATE INDEX "suppliers_tenant_name_idx" ON "suppliers" USING btree ("tenant_id","name_folded","name" collate "C","id");--> statement-breakpoint
CREATE TRIGGER suppliers_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON suppliers
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER supplier_endpoints_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON supplier_endpoints
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();