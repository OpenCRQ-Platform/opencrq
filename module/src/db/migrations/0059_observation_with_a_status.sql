ALTER TABLE "asset_evidence_sources" DROP CONSTRAINT "asset_evidence_sources_origin_ck";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "status" text DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "result" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "observed_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "created_by" uuid;--> statement-breakpoint
CREATE TEMPORARY TABLE "observation_asset_sources" AS
SELECT "supporting_asset_id", "connector_id", min("source_asset_id") AS "first_source_asset_id", array_agg("source_asset_id") AS "source_asset_ids"
FROM "supporting_asset_sources"
WHERE "connector_id" IS NOT NULL
GROUP BY "supporting_asset_id", "connector_id";--> statement-breakpoint
ANALYZE "observation_asset_sources";--> statement-breakpoint
-- The rule of `observationStatus` (observation-status.ts), and the identifiers the connectors now build:
-- Defender's on the device the asset is known by, a technique expectation's on its OpenAEV asset.
CREATE TEMPORARY TABLE "observation_backfill" AS
SELECT
  s."id",
  s."asset_evidence_id",
  s."connector_id",
  s."source_finding_id" AS "old_source_finding_id",
  CASE
    WHEN s."origin" = 'xtm_one' THEN 'xtm_one'
    WHEN i."source" IS NOT NULL THEN i."source"
    WHEN e."mitre_technique_id" IS NOT NULL OR e."misconfiguration_check" IN ('tls-pqc', 'openaev-weakness') THEN 'openaev'
    -- Defender walks an asset whole and scopes nothing, where OpenAEV scopes a CVE by its own asset.
    WHEN e."cve_id" IS NOT NULL THEN CASE WHEN s."scope" = '' THEN 'microsoft_graph' ELSE 'openaev' END
    ELSE 'unknown'
  END AS "source",
  CASE
    WHEN s."origin" = 'xtm_one' AND s."withdrawn_at" IS NOT NULL THEN 'withdrawn'
    WHEN s."origin" = 'connector' AND (s."connector_id" IS NULL OR s."last_reported_at" < m."last_reported_at")
      THEN CASE WHEN d."kind" = 'expectation' THEN 'retired' ELSE 'not_reported' END
    WHEN d."kind" = 'expectation' OR s."is_exposed" THEN 'open'
    ELSE 'fixed'
  END AS "status",
  CASE WHEN d."kind" = 'expectation' THEN CASE WHEN s."is_exposed" THEN 'fail' ELSE 'pass' END END AS "result",
  coalesce(s."evaluated_at", s."last_reported_at") AS "observed_at",
  CASE
    WHEN i."source" = 'microsoft_graph' AND c."cve_id" IS NOT NULL
      AND coalesce(CASE WHEN s."external_reference" = ANY(a."source_asset_ids") THEN s."external_reference" END, a."first_source_asset_id", s."external_reference") IS NOT NULL
      THEN coalesce(CASE WHEN s."external_reference" = ANY(a."source_asset_ids") THEN s."external_reference" END, a."first_source_asset_id", s."external_reference") || ':' || c."cve_id"
    WHEN i."source" = 'openaev' AND t."external_id" IS NOT NULL AND a."first_source_asset_id" IS NOT NULL
      THEN a."first_source_asset_id" || ':' || t."external_id" || ':' || e."expectation_type" || ':' || coalesce(e."security_platform_type", '') || ':' || coalesce(e."source_scenario_id", '')
    ELSE s."source_finding_id"
  END AS "source_finding_id",
  CASE WHEN s."origin" = 'xtm_one' AND s."scope" = '' THEN coalesce(s."pushed_source", '') ELSE s."scope" END AS "scope"
FROM "asset_evidence_sources" s
JOIN "asset_evidence" e ON e."id" = s."asset_evidence_id"
JOIN "finding_definitions" d ON d."id" = e."definition_id"
LEFT JOIN "integration_settings" i ON i."id" = s."connector_id"
LEFT JOIN "asset_enumerations" m ON m."connector_id" = s."connector_id" AND m."supporting_asset_id" = e."supporting_asset_id" AND m."scope" = s."scope"
LEFT JOIN "cve" c ON c."id" = e."cve_id"
LEFT JOIN "mitre_techniques" t ON t."id" = e."mitre_technique_id"
LEFT JOIN "observation_asset_sources" a ON a."supporting_asset_id" = e."supporting_asset_id" AND a."connector_id" = s."connector_id";--> statement-breakpoint
-- Two rows of one finding and connector rebuilt onto one identifier, or onto one another row holds: the
-- first keeps it, the others keep theirs and close as their connector stops refreshing them.
UPDATE "observation_backfill" b SET "source_finding_id" = b."old_source_finding_id"
FROM (
  SELECT "id", row_number() OVER (PARTITION BY "asset_evidence_id", "connector_id", "source_finding_id" ORDER BY "id") AS "rank"
  FROM "observation_backfill"
  WHERE "source_finding_id" <> "old_source_finding_id"
) r
WHERE r."id" = b."id"
  AND (r."rank" > 1 OR EXISTS (
    SELECT 1 FROM "asset_evidence_sources" o
    WHERE o."asset_evidence_id" = b."asset_evidence_id" AND o."connector_id" IS NOT DISTINCT FROM b."connector_id"
      AND o."source_finding_id" = b."source_finding_id" AND o."id" <> b."id"
  ));--> statement-breakpoint
-- Storing what the rows already said changes nothing a reader sees: it rings no doorbell, and `updated_at` stays.
ALTER TABLE "asset_evidence_sources" DISABLE TRIGGER "asset_evidence_sources_notify_data_changed";--> statement-breakpoint
UPDATE "asset_evidence_sources" s SET
  "source" = b."source",
  "status" = b."status",
  "result" = b."result",
  "observed_at" = b."observed_at",
  "source_finding_id" = b."source_finding_id",
  "scope" = b."scope"
FROM "observation_backfill" b
WHERE s."id" = b."id";--> statement-breakpoint
-- A finding with no source row was added by hand: it gets the observation of its author, under its own id.
INSERT INTO "asset_evidence_sources" ("id", "tenant_id", "asset_evidence_id", "connector_id", "source_finding_id", "origin", "source", "status", "observed_at", "created_by", "last_reported_at", "created_at", "updated_at")
SELECT e."id", e."tenant_id", e."id", NULL, e."id"::text, 'manual', 'manual', 'open', e."created_at", e."user_id", e."created_at", e."created_at", e."created_at"
FROM "asset_evidence" e
WHERE NOT EXISTS (SELECT 1 FROM "asset_evidence_sources" s WHERE s."asset_evidence_id" = e."id");--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ENABLE TRIGGER "asset_evidence_sources_notify_data_changed";--> statement-breakpoint
DROP TABLE "observation_backfill";--> statement-breakpoint
DROP TABLE "observation_asset_sources";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ALTER COLUMN "source" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD CONSTRAINT "asset_evidence_sources_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_evidence_sources_created_by_idx" ON "asset_evidence_sources" USING btree ("created_by") WHERE "asset_evidence_sources"."created_by" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD CONSTRAINT "asset_evidence_sources_status_ck" CHECK ("asset_evidence_sources"."status" IN ('open', 'fixed', 'withdrawn', 'not_reported', 'retired'));--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD CONSTRAINT "asset_evidence_sources_result_ck" CHECK ("asset_evidence_sources"."result" IN ('pass', 'fail'));--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD CONSTRAINT "asset_evidence_sources_origin_ck" CHECK ("asset_evidence_sources"."origin" IN ('connector', 'xtm_one', 'manual'));--> statement-breakpoint
CREATE FUNCTION public.integration_settings_close_observations()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  UPDATE public.asset_evidence_sources s
  SET status = CASE WHEN d.kind = 'expectation' THEN 'retired' ELSE 'not_reported' END, updated_at = now()
  FROM public.asset_evidence e
  JOIN public.finding_definitions d ON d.id = e.definition_id
  WHERE s.connector_id = OLD.id
    AND e.id = s.asset_evidence_id
    AND s.status NOT IN ('not_reported', 'retired');
  RETURN OLD;
END
$function$;--> statement-breakpoint
-- The deletion nulls `connector_id`, after which nothing can refresh the connector's observations.
CREATE TRIGGER integration_settings_close_observations
  BEFORE DELETE ON integration_settings
  FOR EACH ROW EXECUTE FUNCTION integration_settings_close_observations();
