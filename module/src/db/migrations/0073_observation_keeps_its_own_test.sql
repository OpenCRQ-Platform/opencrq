ALTER TABLE "asset_evidence_sources" ADD COLUMN "scenario_name" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "run_id" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "inject_id" text;--> statement-breakpoint
-- Storing what the rows already said changes nothing a reader sees: it rings no doorbell, and `updated_at`
-- stays. No observation opens or closes either, which is all the mapping rules read on an update.
ALTER TABLE "asset_evidence_sources" DISABLE TRIGGER "asset_evidence_sources_notify_data_changed";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" DISABLE TRIGGER "asset_evidence_sources_reapply_mapping_rules";--> statement-breakpoint
-- Only OpenAEV runs scenarios: an observation of another source on the same finding names none.
UPDATE "asset_evidence_sources" s SET "scenario_name" = e."source_scenario_name"
FROM "asset_evidence" e
WHERE e."id" = s."asset_evidence_id"
  AND s."source" = 'openaev'
  AND e."source_scenario_name" IS NOT NULL
  AND (s."scope" = '' OR s."scope" = e."source_scenario_id");--> statement-breakpoint
-- A finding names only its own scenario: another one is named by a finding of the tenant it is the own of.
UPDATE "asset_evidence_sources" s SET "scenario_name" = known."source_scenario_name"
FROM (
  SELECT DISTINCT ON ("tenant_id", "source_scenario_id") "tenant_id", "source_scenario_id", "source_scenario_name"
  FROM "asset_evidence"
  WHERE "source_scenario_id" IS NOT NULL AND "source_scenario_name" IS NOT NULL
  ORDER BY "tenant_id", "source_scenario_id", "updated_at" DESC, "id" DESC
) known
WHERE s."scenario_name" IS NULL
  AND s."source" = 'openaev'
  AND s."scope" <> ''
  AND known."tenant_id" = s."tenant_id"
  AND known."source_scenario_id" = s."scope";--> statement-breakpoint
UPDATE "asset_evidence_sources" s SET "run_id" = v."source_simulation_id", "inject_id" = v."source_inject_id"
FROM (
  SELECT DISTINCT ON ("asset_evidence_id", "connector_id", "source_finding_id")
    "asset_evidence_id", "connector_id", "source_finding_id", "source_simulation_id", "source_inject_id"
  FROM "asset_evidence_verdicts"
  ORDER BY "asset_evidence_id", "connector_id", "source_finding_id", "observed_at" DESC, "recorded_at" DESC, "id" DESC
) v
WHERE v."asset_evidence_id" = s."asset_evidence_id"
  AND v."connector_id" IS NOT DISTINCT FROM s."connector_id"
  AND v."source_finding_id" IS NOT DISTINCT FROM s."source_finding_id"
  AND (v."source_simulation_id" IS NOT NULL OR v."source_inject_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ENABLE TRIGGER "asset_evidence_sources_reapply_mapping_rules";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ENABLE TRIGGER "asset_evidence_sources_notify_data_changed";
