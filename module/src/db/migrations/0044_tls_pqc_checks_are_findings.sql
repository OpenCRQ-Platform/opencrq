ALTER TABLE "asset_evidence_verdicts" ADD COLUMN "source_simulation_id" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_verdicts" ADD COLUMN "source_inject_id" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_verdicts" ADD COLUMN "openaev_scenario_id" text;--> statement-breakpoint
CREATE INDEX "asset_evidence_verdicts_simulation_idx" ON "asset_evidence_verdicts" USING btree ("tenant_id","source_simulation_id") WHERE "asset_evidence_verdicts"."source_simulation_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "asset_evidence_verdicts_scenario_idx" ON "asset_evidence_verdicts" USING btree ("openaev_scenario_id","source_simulation_id") WHERE "asset_evidence_verdicts"."openaev_scenario_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "asset_evidence_verdicts_evidence_observed_idx" ON "asset_evidence_verdicts" USING btree ("asset_evidence_id","observed_at" DESC NULLS FIRST,"recorded_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
-- The certificate kinds count against data in transit encryption by default, on every tenant.
UPDATE "measurement_rules" AS r
SET "capability_id" = dit."id", "updated_at" = now()
FROM "control_capabilities" AS dit, "control_capabilities" AS pki
WHERE dit."external_id" = 'DIT'
  AND pki."external_id" = 'PKI'
  AND r."capability_id" = pki."id"
  AND r."is_default"
  AND r."type" = 'misconfiguration'
  AND r."misconfiguration_check" = 'tls-pqc'
  AND r."misconfiguration_kind" IN ('ca_on_p256', 'key_below_transition_floor', 'weak_certificate')
  AND NOT EXISTS (
    SELECT 1 FROM "measurement_rules" AS taken
    WHERE taken."tenant_id" = r."tenant_id"
      AND taken."type" = 'misconfiguration'
      AND taken."misconfiguration_check" = r."misconfiguration_check"
      AND taken."misconfiguration_kind" = r."misconfiguration_kind"
      AND taken."capability_id" = dit."id"
  );--> statement-breakpoint
-- A failed handshake and a port not checked are no checks: the run did not see the port.
DELETE FROM "asset_evidence"
WHERE "misconfiguration_check" = 'tls-pqc' AND "misconfiguration_kind" IN ('handshake_failed', 'not_checked');--> statement-breakpoint
-- A check on a port is enumerated under its port, so a run that did not reach the port leaves it as it was.
UPDATE "asset_evidence_sources" AS s
SET "scope" = s."scope" || ':' || e."misconfiguration_port", "updated_at" = now()
FROM "asset_evidence" AS e
WHERE e."id" = s."asset_evidence_id"
  AND e."misconfiguration_check" = 'tls-pqc'
  AND e."misconfiguration_port" IS NOT NULL
  AND s."scope" LIKE 'tls-pqc:%'
  AND s."scope" NOT LIKE 'tls-pqc:%:%';--> statement-breakpoint
-- The verdicts of an asset no hybrid key exchange finding holds yet get one, with no port, named after
-- its latest verdict, so that their history has a finding to go into.
INSERT INTO "asset_evidence" (
  "id", "supporting_asset_id", "tenant_id", "misconfiguration_check", "misconfiguration_kind",
  "evaluated_at", "source_simulation_id", "source_inject_id", "created_at", "updated_at"
)
SELECT DISTINCT ON (v."supporting_asset_id")
  v."id", v."supporting_asset_id", v."tenant_id", 'tls-pqc', 'no_hybrid_key_exchange',
  v."checked_at", v."simulation_id", v."inject_id",
  (SELECT min(first."checked_at") FROM "openaev_check_verdicts" AS first WHERE first."supporting_asset_id" = v."supporting_asset_id" AND first."verdict" <> 'skipped'),
  now()
FROM "openaev_check_verdicts" AS v
WHERE v."verdict" <> 'skipped'
  AND NOT EXISTS (
    SELECT 1 FROM "asset_evidence" AS e
    WHERE e."supporting_asset_id" = v."supporting_asset_id"
      AND e."misconfiguration_check" = 'tls-pqc'
      AND e."misconfiguration_kind" = 'no_hybrid_key_exchange'
  )
ORDER BY v."supporting_asset_id", v."checked_at" DESC, v."id" DESC;--> statement-breakpoint
INSERT INTO "asset_evidence_sources" (
  "id", "tenant_id", "asset_evidence_id", "connector_id", "source_finding_id", "scope", "is_exposed",
  "first_seen_at", "last_seen_at", "last_reported_at", "evaluated_at"
)
SELECT
  v."id", v."tenant_id", e."id", v."connector_id",
  v."openaev_asset_id" || ':tls-pqc:no_hybrid_key_exchange:', 'tls-pqc:' || v."openaev_asset_id",
  CASE WHEN v."misconfiguration_kinds" IS NULL THEN v."verdict" = 'failed' ELSE 'no_hybrid_key_exchange' = ANY(v."misconfiguration_kinds") END,
  e."created_at", v."checked_at", now(), v."checked_at"
FROM "asset_evidence" AS e
JOIN "openaev_check_verdicts" AS v ON v."id" = e."id";--> statement-breakpoint
INSERT INTO "asset_evidence_history" ("id", "tenant_id", "asset_evidence_id", "state_changed_at", "observed_at", "state", "origin")
SELECT
  s."id", s."tenant_id", s."asset_evidence_id", v."updated_at", v."checked_at",
  CASE WHEN s."is_exposed" THEN 'applicable' ELSE 'dismissed' END,
  CASE WHEN s."is_exposed" THEN 'exposed' ELSE 'not_exposed' END
FROM "asset_evidence_sources" AS s
JOIN "openaev_check_verdicts" AS v ON v."id" = s."id";--> statement-breakpoint
-- Every run the verdicts kept becomes a run of the hybrid key exchange findings of its OpenAEV asset.
INSERT INTO "asset_evidence_verdicts" (
  "id", "tenant_id", "asset_evidence_id", "connector_id", "source_finding_id", "is_exposed",
  "observed_at", "recorded_at", "source_simulation_id", "source_inject_id", "openaev_scenario_id"
)
SELECT
  gen_random_uuid(), v."tenant_id", e."id", v."connector_id", s."source_finding_id",
  CASE WHEN v."misconfiguration_kinds" IS NULL THEN v."verdict" = 'failed' ELSE 'no_hybrid_key_exchange' = ANY(v."misconfiguration_kinds") END,
  v."checked_at", v."updated_at", v."simulation_id", v."inject_id", v."openaev_scenario_id"
FROM "openaev_check_verdicts" AS v
JOIN "asset_evidence" AS e
  ON e."supporting_asset_id" = v."supporting_asset_id"
  AND e."misconfiguration_check" = 'tls-pqc'
  AND e."misconfiguration_kind" = 'no_hybrid_key_exchange'
JOIN "asset_evidence_sources" AS s
  ON s."asset_evidence_id" = e."id"
  AND s."connector_id" = v."connector_id"
  AND s."source_finding_id" LIKE v."openaev_asset_id" || ':%'
WHERE v."verdict" <> 'skipped';--> statement-breakpoint
ALTER TABLE "openaev_check_verdicts" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "openaev_check_verdicts" CASCADE;
