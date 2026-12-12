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
ALTER TABLE "asset_evidence_verdicts" DROP COLUMN "openaev_scenario_id";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "name_pattern";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "name_pattern_kind";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "tag";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "injector_type";--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_type_ck" CHECK ("measurement_rules"."type" IN ('misconfiguration'));--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_condition_ck" CHECK (num_nonnulls("measurement_rules"."misconfiguration_check", "measurement_rules"."misconfiguration_kind") = 2);