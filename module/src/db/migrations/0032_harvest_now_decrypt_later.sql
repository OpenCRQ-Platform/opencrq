CREATE TABLE "crq_failing_fix_what_if_results" (
	"id" uuid PRIMARY KEY NOT NULL,
	"run_id" uuid NOT NULL,
	"control_id" uuid NOT NULL,
	"failing_assets" integer NOT NULL,
	"ale_reduction_mean" double precision,
	"ale_reduction_p10" double precision,
	"ale_reduction_p90" double precision,
	"supplier_id" uuid,
	CONSTRAINT "crq_failing_fix_what_if_results_run_control_supplier_uniq" UNIQUE NULLS NOT DISTINCT("run_id","control_id","supplier_id"),
	CONSTRAINT "crq_failing_fix_what_if_results_failing_ck" CHECK ("crq_failing_fix_what_if_results"."failing_assets" > 0)
);
--> statement-breakpoint
CREATE TABLE "crq_retention_what_if_results" (
	"id" uuid PRIMARY KEY NOT NULL,
	"run_id" uuid NOT NULL,
	"lifetime_years" integer NOT NULL,
	"ale_reduction_mean" double precision,
	"ale_reduction_p10" double precision,
	"ale_reduction_p90" double precision,
	CONSTRAINT "crq_retention_what_if_results_run_lifetime_uniq" UNIQUE("run_id","lifetime_years"),
	CONSTRAINT "crq_retention_what_if_results_lifetime_ck" CHECK ("crq_retention_what_if_results"."lifetime_years" > 0)
);
--> statement-breakpoint
CREATE TABLE "crq_top_rung_what_if_results" (
	"id" uuid PRIMARY KEY NOT NULL,
	"run_id" uuid NOT NULL,
	"control_id" uuid NOT NULL,
	"current_strength" text NOT NULL,
	"upgraded_strength" text NOT NULL,
	"ale_reduction_mean" double precision,
	"ale_reduction_p10" double precision,
	"ale_reduction_p90" double precision,
	CONSTRAINT "crq_top_rung_what_if_results_run_control_uniq" UNIQUE("run_id","control_id")
);
--> statement-breakpoint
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
	"inject_gone_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "openaev_check_verdicts_check_name_ck" CHECK ("openaev_check_verdicts"."check_name" IN ('tls-pqc')),
	CONSTRAINT "openaev_check_verdicts_verdict_ck" CHECK ("openaev_check_verdicts"."verdict" IN ('passed', 'failed', 'skipped')),
	CONSTRAINT "openaev_check_verdicts_source_ck" CHECK ("openaev_check_verdicts"."source" IN ('trace', 'deduction'))
);
--> statement-breakpoint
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
ALTER TABLE "asset_evidence" DROP CONSTRAINT "asset_evidence_uq";--> statement-breakpoint
ALTER TABLE "asset_evidence" DROP CONSTRAINT "asset_evidence_fk_exclusive_chk";--> statement-breakpoint
ALTER TABLE "openaev_assets" ADD COLUMN "is_endpoint" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "risk_scenarios" ADD COLUMN "entry_path" text DEFAULT 'any_initial_access' NOT NULL;--> statement-breakpoint
ALTER TABLE "risk_scenarios" ADD COLUMN "initial_access_technique_external_id" text;--> statement-breakpoint
ALTER TABLE "risk_scenarios" ADD COLUMN "framing" text DEFAULT 'full_chain' NOT NULL;--> statement-breakpoint
ALTER TABLE "control_capability_edges" ADD COLUMN "unusable_duration" text;--> statement-breakpoint
ALTER TABLE "primary_assets" ADD COLUMN "sensitivity_lifetime_years" integer;--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD COLUMN "misconfiguration_check" text;--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD COLUMN "misconfiguration_kind" text;--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD COLUMN "misconfiguration_port" integer;--> statement-breakpoint
ALTER TABLE "crq_indicator_runs" ADD COLUMN "decrypted_while_sensitive_share" double precision;--> statement-breakpoint
ALTER TABLE "threat_analyses" ADD COLUMN "harvest_labelled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "threat_analysis_outcome_probabilities" ADD COLUMN "judged_by_label" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "crq_failing_fix_what_if_results" ADD CONSTRAINT "crq_failing_fix_what_if_results_run_id_crq_indicator_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."crq_indicator_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crq_failing_fix_what_if_results" ADD CONSTRAINT "crq_failing_fix_what_if_results_control_id_control_capabilities_id_fk" FOREIGN KEY ("control_id") REFERENCES "public"."control_capabilities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crq_retention_what_if_results" ADD CONSTRAINT "crq_retention_what_if_results_run_id_crq_indicator_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."crq_indicator_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crq_top_rung_what_if_results" ADD CONSTRAINT "crq_top_rung_what_if_results_run_id_crq_indicator_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."crq_indicator_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crq_top_rung_what_if_results" ADD CONSTRAINT "crq_top_rung_what_if_results_control_id_control_capabilities_id_fk" FOREIGN KEY ("control_id") REFERENCES "public"."control_capabilities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openaev_check_verdicts" ADD CONSTRAINT "openaev_check_verdicts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openaev_check_verdicts" ADD CONSTRAINT "openaev_check_verdicts_connector_id_integration_settings_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."integration_settings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openaev_check_verdicts" ADD CONSTRAINT "openaev_check_verdicts_supporting_asset_tenant_fk" FOREIGN KEY ("supporting_asset_id","tenant_id") REFERENCES "public"."supporting_assets"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_endpoints" ADD CONSTRAINT "supplier_endpoints_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_endpoints" ADD CONSTRAINT "supplier_endpoints_supplier_fk" FOREIGN KEY ("supplier_id","tenant_id") REFERENCES "public"."suppliers"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_endpoints" ADD CONSTRAINT "supplier_endpoints_supporting_asset_fk" FOREIGN KEY ("supporting_asset_id","tenant_id") REFERENCES "public"."supporting_assets"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "crq_failing_fix_what_if_results_control_idx" ON "crq_failing_fix_what_if_results" USING btree ("control_id");--> statement-breakpoint
CREATE INDEX "crq_top_rung_what_if_results_control_idx" ON "crq_top_rung_what_if_results" USING btree ("control_id");--> statement-breakpoint
CREATE UNIQUE INDEX "openaev_check_verdicts_inject_asset_idx" ON "openaev_check_verdicts" USING btree ("connector_id","openaev_asset_id","check_name","inject_id");--> statement-breakpoint
CREATE INDEX "openaev_check_verdicts_asset_latest_idx" ON "openaev_check_verdicts" USING btree ("tenant_id","supporting_asset_id","check_name","checked_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "supplier_endpoints_supporting_asset_idx" ON "supplier_endpoints" USING btree ("supporting_asset_id","tenant_id");--> statement-breakpoint
CREATE INDEX "suppliers_tenant_name_idx" ON "suppliers" USING btree ("tenant_id","name_folded","name" collate "C","id");--> statement-breakpoint
CREATE INDEX "asset_evidence_misconfiguration_tenant_idx" ON "asset_evidence" USING btree ("tenant_id","misconfiguration_kind") WHERE "asset_evidence"."misconfiguration_kind" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD CONSTRAINT "asset_evidence_uq" UNIQUE NULLS NOT DISTINCT("supporting_asset_id","cve_id","mitre_technique_id","expectation_type","security_platform_type","source_scenario_id","misconfiguration_check","misconfiguration_kind","misconfiguration_port");--> statement-breakpoint
ALTER TABLE "risk_scenarios" ADD CONSTRAINT "risk_scenarios_entry_path_ck" CHECK ("risk_scenarios"."entry_path" IN ('any_initial_access', 'chosen_initial_access', 'already_inside', 'outside_perimeter'));--> statement-breakpoint
ALTER TABLE "risk_scenarios" ADD CONSTRAINT "risk_scenarios_framing_ck" CHECK ("risk_scenarios"."framing" IN ('full_chain', 'access_assumed'));--> statement-breakpoint
ALTER TABLE "risk_scenarios" ADD CONSTRAINT "risk_scenarios_chosen_initial_access_ck" CHECK (("risk_scenarios"."entry_path" = 'chosen_initial_access') = ("risk_scenarios"."initial_access_technique_external_id" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "control_capability_edges" ADD CONSTRAINT "control_capability_edges_unusable_duration_ck" CHECK (("control_capability_edges"."function" = 'renders_unusable') = ("control_capability_edges"."unusable_duration" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "primary_assets" ADD CONSTRAINT "primary_assets_sensitivity_lifetime_ck" CHECK ("primary_assets"."sensitivity_lifetime_years" BETWEEN 1 AND 100);--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD CONSTRAINT "asset_evidence_fk_exclusive_chk" CHECK (("asset_evidence"."cve_id" IS NOT NULL AND "asset_evidence"."mitre_technique_id" IS NULL AND "asset_evidence"."expectation_type" IS NULL AND "asset_evidence"."misconfiguration_check" IS NULL AND "asset_evidence"."misconfiguration_kind" IS NULL AND "asset_evidence"."misconfiguration_port" IS NULL) OR ("asset_evidence"."cve_id" IS NULL AND "asset_evidence"."mitre_technique_id" IS NOT NULL AND "asset_evidence"."expectation_type" IS NOT NULL AND "asset_evidence"."misconfiguration_check" IS NULL AND "asset_evidence"."misconfiguration_kind" IS NULL AND "asset_evidence"."misconfiguration_port" IS NULL) OR ("asset_evidence"."cve_id" IS NULL AND "asset_evidence"."mitre_technique_id" IS NULL AND "asset_evidence"."expectation_type" IS NULL AND "asset_evidence"."misconfiguration_check" IS NOT NULL AND "asset_evidence"."misconfiguration_kind" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "threat_analysis_outcome_probabilities" ADD CONSTRAINT "threat_analysis_outcome_probabilities_label_judged_ck" CHECK (NOT "threat_analysis_outcome_probabilities"."judged_by_label" OR "threat_analysis_outcome_probabilities"."judged");--> statement-breakpoint
CREATE TRIGGER openaev_check_verdicts_notify_data_changed AFTER INSERT OR DELETE OR UPDATE ON public.openaev_check_verdicts FOR EACH ROW EXECUTE FUNCTION public.notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER suppliers_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON suppliers
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER supplier_endpoints_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON supplier_endpoints
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER crq_failing_fix_what_if_results_notify_data_changed AFTER INSERT OR UPDATE OR DELETE ON crq_failing_fix_what_if_results FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant_via_crq_run();--> statement-breakpoint
CREATE TRIGGER crq_top_rung_what_if_results_notify_data_changed AFTER INSERT OR UPDATE OR DELETE ON crq_top_rung_what_if_results FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant_via_crq_run();--> statement-breakpoint
CREATE TRIGGER crq_retention_what_if_results_notify_data_changed AFTER INSERT OR UPDATE OR DELETE ON crq_retention_what_if_results FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant_via_crq_run();