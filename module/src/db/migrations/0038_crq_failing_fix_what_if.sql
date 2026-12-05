CREATE TABLE "crq_failing_fix_what_if_results" (
	"id" uuid PRIMARY KEY NOT NULL,
	"run_id" uuid NOT NULL,
	"control_id" uuid NOT NULL,
	"failing_assets" integer NOT NULL,
	"ale_reduction_mean" double precision,
	"ale_reduction_p10" double precision,
	"ale_reduction_p90" double precision,
	CONSTRAINT "crq_failing_fix_what_if_results_run_control_uniq" UNIQUE("run_id","control_id"),
	CONSTRAINT "crq_failing_fix_what_if_results_failing_ck" CHECK ("crq_failing_fix_what_if_results"."failing_assets" > 0)
);
--> statement-breakpoint
ALTER TABLE "crq_failing_fix_what_if_results" ADD CONSTRAINT "crq_failing_fix_what_if_results_run_id_crq_indicator_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."crq_indicator_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crq_failing_fix_what_if_results" ADD CONSTRAINT "crq_failing_fix_what_if_results_control_id_control_capabilities_id_fk" FOREIGN KEY ("control_id") REFERENCES "public"."control_capabilities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "crq_failing_fix_what_if_results_control_idx" ON "crq_failing_fix_what_if_results" USING btree ("control_id");
--> statement-breakpoint
CREATE TRIGGER crq_failing_fix_what_if_results_notify_data_changed AFTER INSERT OR UPDATE OR DELETE ON crq_failing_fix_what_if_results FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant_via_crq_run();
