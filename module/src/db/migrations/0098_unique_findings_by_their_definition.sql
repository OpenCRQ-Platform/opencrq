-- A unique finding is stored by its definition: an attack group, grouped by technique and function across its definitions, keeps those two.
ALTER TABLE "unique_finding_scores" ADD COLUMN "definition_id" uuid;--> statement-breakpoint
UPDATE "unique_finding_scores" AS u
SET "definition_id" = d."id"
FROM "finding_definitions" AS d
WHERE u."cve_id" IS NOT NULL AND d."id" = u."cve_id" AND d."tenant_id" = u."tenant_id";--> statement-breakpoint
UPDATE "unique_finding_scores" AS u
SET "definition_id" = d."id"
FROM "finding_definitions" AS d
WHERE u."check_name" IS NOT NULL AND d."kind" = 'compliance_check' AND d."identifier" = u."check_name" AND d."tenant_id" = u."tenant_id";--> statement-breakpoint
UPDATE "unique_finding_scores" AS u
SET "definition_id" = filed."definition_id"
FROM (
  SELECT e."tenant_id", e."misconfiguration_check", e."misconfiguration_kind", e."misconfiguration_detail", min(e."definition_id"::text)::uuid AS "definition_id"
  FROM "asset_evidence" AS e
  INNER JOIN "finding_definitions" AS d ON d."id" = e."definition_id" AND d."tenant_id" = e."tenant_id" AND d."kind" = 'misconfiguration'
  WHERE e."misconfiguration_kind" IS NOT NULL
  GROUP BY e."tenant_id", e."misconfiguration_check", e."misconfiguration_kind", e."misconfiguration_detail"
) AS filed
WHERE u."definition_id" IS NULL AND u."mitre_technique_id" IS NULL AND u."misconfiguration_kind" IS NOT NULL
  AND filed."tenant_id" = u."tenant_id" AND filed."misconfiguration_check" = u."misconfiguration_check"
  AND filed."misconfiguration_kind" = u."misconfiguration_kind" AND filed."misconfiguration_detail" IS NOT DISTINCT FROM u."misconfiguration_detail";--> statement-breakpoint
DELETE FROM "unique_finding_scores" WHERE "definition_id" IS NULL AND "mitre_technique_id" IS NULL;--> statement-breakpoint
DELETE FROM "unique_finding_scores" AS u
USING "unique_finding_scores" AS kept
WHERE u."id" > kept."id" AND u."tenant_id" = kept."tenant_id"
  AND u."organization_id" IS NOT DISTINCT FROM kept."organization_id"
  AND u."definition_id" IS NOT DISTINCT FROM kept."definition_id"
  AND u."mitre_technique_id" IS NOT DISTINCT FROM kept."mitre_technique_id"
  AND u."expectation_type" IS NOT DISTINCT FROM kept."expectation_type";--> statement-breakpoint
ALTER TABLE "unique_finding_scores" DROP CONSTRAINT "unique_finding_scores_group_uq";--> statement-breakpoint
ALTER TABLE "unique_finding_scores" DROP CONSTRAINT "unique_finding_scores_cve_id_cve_id_fk";--> statement-breakpoint
ALTER TABLE "unique_finding_scores" DROP CONSTRAINT "unique_finding_scores_attack_capability_id_control_capabilities_id_fk";--> statement-breakpoint
DROP INDEX "unique_finding_scores_cve_idx";--> statement-breakpoint
DROP INDEX "unique_finding_scores_attack_capability_idx";--> statement-breakpoint
ALTER TABLE "unique_finding_scores" DROP COLUMN "cve_id";--> statement-breakpoint
ALTER TABLE "unique_finding_scores" DROP COLUMN "attack_capability_id";--> statement-breakpoint
ALTER TABLE "unique_finding_scores" DROP COLUMN "attack_function";--> statement-breakpoint
ALTER TABLE "unique_finding_scores" DROP COLUMN "attack_technique";--> statement-breakpoint
ALTER TABLE "unique_finding_scores" DROP COLUMN "attack_procedure_id";--> statement-breakpoint
ALTER TABLE "unique_finding_scores" DROP COLUMN "check_name";--> statement-breakpoint
ALTER TABLE "unique_finding_scores" ADD CONSTRAINT "unique_finding_scores_definition_fk" FOREIGN KEY ("definition_id","tenant_id") REFERENCES "public"."finding_definitions"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "unique_finding_scores_definition_idx" ON "unique_finding_scores" USING btree ("tenant_id","definition_id") WHERE "unique_finding_scores"."definition_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "unique_finding_scores" ADD CONSTRAINT "unique_finding_scores_group_uq" UNIQUE NULLS NOT DISTINCT("tenant_id","organization_id","definition_id","mitre_technique_id","expectation_type");
