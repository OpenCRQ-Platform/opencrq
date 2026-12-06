ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_type_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_condition_ck";--> statement-breakpoint
DROP INDEX "measurement_rules_tenant_default_idx";--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "misconfiguration_check" text;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD COLUMN "misconfiguration_kind" text;--> statement-breakpoint
CREATE UNIQUE INDEX "measurement_rules_misconfiguration_idx" ON "measurement_rules" USING btree ("tenant_id","misconfiguration_check","misconfiguration_kind","capability_id") WHERE "measurement_rules"."type" = 'misconfiguration';--> statement-breakpoint
CREATE UNIQUE INDEX "measurement_rules_tenant_default_idx" ON "measurement_rules" USING btree ("tenant_id") WHERE "measurement_rules"."is_default" AND "measurement_rules"."type" = 'openaev_scenario';--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_misconfiguration_check_ck" CHECK ("measurement_rules"."misconfiguration_check" IN ('tls-pqc', 'openaev-weakness', 'xtm-one-weakness'));--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_misconfiguration_kind_ck" CHECK ("measurement_rules"."misconfiguration_kind" IN ('handshake_failed', 'no_hybrid_key_exchange', 'legacy_protocol', 'no_tls13', 'ca_on_p256', 'key_below_transition_floor', 'weak_certificate', 'not_checked', 'openaev_weakness', 'xtm_one_weakness'));--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_type_ck" CHECK ("measurement_rules"."type" IN ('openaev_scenario', 'misconfiguration'));--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_condition_ck" CHECK (CASE "measurement_rules"."type"
    WHEN 'openaev_scenario' THEN num_nonnulls("measurement_rules"."name_pattern", "measurement_rules"."tag", "measurement_rules"."injector_type") > 0
      AND num_nonnulls("measurement_rules"."misconfiguration_check", "measurement_rules"."misconfiguration_kind") = 0
    ELSE num_nonnulls("measurement_rules"."name_pattern", "measurement_rules"."tag", "measurement_rules"."injector_type") = 0
      AND num_nonnulls("measurement_rules"."misconfiguration_check", "measurement_rules"."misconfiguration_kind") = 2
  END);--> statement-breakpoint
-- A failed handshake reads as untested: the check could not see the key exchange. Only the latest
-- run of an asset still holds its findings, so older verdicts keep what they read.
UPDATE "openaev_check_verdicts" AS "v" SET "verdict" = 'skipped', "updated_at" = now()
WHERE "v"."check_name" = 'tls-pqc'
  AND "v"."verdict" = 'failed'
  AND EXISTS (
    SELECT 1 FROM "asset_evidence" AS "e"
    WHERE "e"."tenant_id" = "v"."tenant_id"
      AND "e"."supporting_asset_id" = "v"."supporting_asset_id"
      AND "e"."source_inject_id" = "v"."inject_id"
      AND "e"."misconfiguration_check" = 'tls-pqc'
      AND "e"."misconfiguration_kind" = 'handshake_failed'
  )
  AND NOT EXISTS (
    SELECT 1 FROM "asset_evidence" AS "e"
    WHERE "e"."tenant_id" = "v"."tenant_id"
      AND "e"."supporting_asset_id" = "v"."supporting_asset_id"
      AND "e"."source_inject_id" = "v"."inject_id"
      AND "e"."misconfiguration_check" = 'tls-pqc'
      AND "e"."misconfiguration_kind" = 'no_hybrid_key_exchange'
  );