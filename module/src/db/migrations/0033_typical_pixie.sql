CREATE TABLE "crq_indicator_run_entry_techniques" (
	"id" uuid PRIMARY KEY NOT NULL,
	"run_id" uuid NOT NULL,
	"technique_external_id" text NOT NULL,
	"attempts_mean" double precision NOT NULL,
	"enter_mean" double precision NOT NULL,
	"rights_pass_mean" double precision NOT NULL,
	"reach_pass_mean" double precision NOT NULL,
	"encrypt_pass_mean" double precision NOT NULL,
	"containment_mean" double precision NOT NULL,
	"ale_mean" double precision,
	"successful_entry_share" double precision NOT NULL
);
--> statement-breakpoint
CREATE TABLE "crq_indicator_run_entry_controls" (
	"id" uuid PRIMARY KEY NOT NULL,
	"run_id" uuid NOT NULL,
	"technique_external_id" text NOT NULL,
	"control_external_id" text NOT NULL,
	"share" double precision NOT NULL,
	"before" double precision NOT NULL,
	"after" double precision NOT NULL,
	"source_key" text,
	"kind" text
);
--> statement-breakpoint
ALTER TABLE "crq_indicator_runs" ADD COLUMN "engine" text DEFAULT 'attack-run' NOT NULL;
--> statement-breakpoint
ALTER TABLE "crq_control_what_if_results" ADD COLUMN "explanation_technique" text;
--> statement-breakpoint
ALTER TABLE "crq_control_what_if_results" ADD COLUMN "explanation_target" text;
--> statement-breakpoint
ALTER TABLE "crq_control_what_if_results" ADD COLUMN "explanation_rung" text;
--> statement-breakpoint
ALTER TABLE "crq_control_what_if_results" ADD COLUMN "explanation_effect_likely" double precision;
--> statement-breakpoint
ALTER TABLE "crq_control_what_if_results" ADD COLUMN "explanation_source_key" text;
--> statement-breakpoint
ALTER TABLE "crq_control_what_if_results" ADD COLUMN "explanation_kind" text;
--> statement-breakpoint
ALTER TABLE "crq_indicator_runs" ADD COLUMN "patch_operating_effectiveness" double precision;
--> statement-breakpoint
ALTER TABLE "crq_indicator_runs" ADD COLUMN "patch_observed_cves" integer;
--> statement-breakpoint
ALTER TABLE "crq_indicator_run_entry_techniques" ADD CONSTRAINT "crq_indicator_run_entry_techniques_run_id_crq_indicator_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."crq_indicator_runs"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "crq_indicator_run_entry_controls" ADD CONSTRAINT "crq_indicator_run_entry_controls_run_id_crq_indicator_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."crq_indicator_runs"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "crq_indicator_run_entry_techniques_run_idx" ON "crq_indicator_run_entry_techniques" USING btree ("run_id");
--> statement-breakpoint
CREATE INDEX "crq_indicator_run_entry_controls_run_idx" ON "crq_indicator_run_entry_controls" USING btree ("run_id");
--> statement-breakpoint
CREATE TRIGGER crq_indicator_run_entry_techniques_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON crq_indicator_run_entry_techniques
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant_via_crq_run();
--> statement-breakpoint
CREATE TRIGGER crq_indicator_run_entry_controls_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON crq_indicator_run_entry_controls
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant_via_crq_run();
