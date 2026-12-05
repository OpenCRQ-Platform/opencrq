CREATE TABLE "openaev_check_verdicts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"connector_id" uuid NOT NULL,
	"supporting_asset_id" uuid NOT NULL,
	"openaev_asset_id" text NOT NULL,
	"check_name" text NOT NULL,
	"inject_id" text NOT NULL,
	"simulation_id" text,
	"verdict" text NOT NULL,
	"source" text NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "openaev_check_verdicts_check_name_ck" CHECK ("openaev_check_verdicts"."check_name" IN ('tls-pqc')),
	CONSTRAINT "openaev_check_verdicts_verdict_ck" CHECK ("openaev_check_verdicts"."verdict" IN ('passed', 'failed', 'skipped')),
	CONSTRAINT "openaev_check_verdicts_source_ck" CHECK ("openaev_check_verdicts"."source" IN ('trace', 'deduction'))
);
--> statement-breakpoint
ALTER TABLE "openaev_check_verdicts" ADD CONSTRAINT "openaev_check_verdicts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openaev_check_verdicts" ADD CONSTRAINT "openaev_check_verdicts_connector_id_integration_settings_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."integration_settings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openaev_check_verdicts" ADD CONSTRAINT "openaev_check_verdicts_supporting_asset_tenant_fk" FOREIGN KEY ("supporting_asset_id","tenant_id") REFERENCES "public"."supporting_assets"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "openaev_check_verdicts_inject_asset_idx" ON "openaev_check_verdicts" USING btree ("connector_id","openaev_asset_id","check_name","inject_id");--> statement-breakpoint
CREATE INDEX "openaev_check_verdicts_asset_latest_idx" ON "openaev_check_verdicts" USING btree ("tenant_id","supporting_asset_id","check_name","checked_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
CREATE TRIGGER openaev_check_verdicts_notify_data_changed AFTER INSERT OR DELETE OR UPDATE ON public.openaev_check_verdicts FOR EACH ROW EXECUTE FUNCTION public.notify_data_changed_tenant();