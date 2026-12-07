ALTER TABLE "unique_finding_scores" DROP CONSTRAINT "unique_finding_scores_group_uq";--> statement-breakpoint
ALTER TABLE "unique_finding_scores" ADD COLUMN "misconfiguration_check" text;--> statement-breakpoint
ALTER TABLE "unique_finding_scores" ADD COLUMN "misconfiguration_kind" text;--> statement-breakpoint
ALTER TABLE "unique_finding_scores" ADD CONSTRAINT "unique_finding_scores_group_uq" UNIQUE NULLS NOT DISTINCT("tenant_id","organization_id","cve_id","mitre_technique_id","expectation_type","misconfiguration_check","misconfiguration_kind");