ALTER TABLE "control_point_attachments" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "control_point_suppressions" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "openaev_control_points" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "control_point_attachments" CASCADE;--> statement-breakpoint
DROP TABLE "control_point_suppressions" CASCADE;--> statement-breakpoint
DROP TABLE "openaev_control_points" CASCADE;--> statement-breakpoint
DELETE FROM "measurement_rules" WHERE "type" = 'openaev_scenario';--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_pattern_pair_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_pattern_kind_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_type_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_condition_ck";--> statement-breakpoint
DROP INDEX "asset_evidence_verdicts_scenario_idx";--> statement-breakpoint
DROP INDEX "measurement_rules_tenant_default_idx";--> statement-breakpoint
ALTER TABLE "openaev_scan_measurements" ADD COLUMN "inject_id" text;--> statement-breakpoint
CREATE INDEX "asset_evidence_verdicts_inject_idx" ON "asset_evidence_verdicts" USING btree ("tenant_id","source_inject_id") WHERE "asset_evidence_verdicts"."source_inject_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_evidence_verdicts" DROP COLUMN "openaev_scenario_id";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "name_pattern";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "name_pattern_kind";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "tag";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "injector_type";--> statement-breakpoint
ALTER TABLE "openaev_scan_measurements" DROP CONSTRAINT "openaev_scan_measurements_pk";
--> statement-breakpoint
ALTER TABLE "openaev_scan_measurements" ADD CONSTRAINT "openaev_scan_measurements_pk" PRIMARY KEY("connector_id","observation_id");--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_type_ck" CHECK ("measurement_rules"."type" IN ('misconfiguration'));--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_condition_ck" CHECK (num_nonnulls("measurement_rules"."misconfiguration_check", "measurement_rules"."misconfiguration_kind") = 2);