ALTER TABLE "asset_enumerations" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "asset_enumerations" CASCADE;--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_type_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_misconfiguration_check_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_misconfiguration_kind_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_attack_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_tests_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_condition_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_tests_capability_id_control_capabilities_id_fk";
--> statement-breakpoint
DROP INDEX "measurement_rules_misconfiguration_idx";--> statement-breakpoint
DROP INDEX "measurement_rules_tests_capability_idx";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "type";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "misconfiguration_check";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "misconfiguration_kind";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "tests_family";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "tests_capability_id";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "tests_technique";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "tests_procedure_id";--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_tests_ck" CHECK ("measurement_rules"."kind" IN ('attack_simulation', 'compliance_check') OR "measurement_rules"."tests_function" IS NULL);--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_condition_ck" CHECK (num_nonnulls("measurement_rules"."source", "measurement_rules"."sub_source", "measurement_rules"."kind", "measurement_rules"."code_value", "measurement_rules"."name_value", "measurement_rules"."tests_function") > 0);