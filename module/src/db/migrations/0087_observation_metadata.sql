CREATE TABLE "asset_evidence_source_metadata" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"asset_evidence_source_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"label" text NOT NULL,
	"value" text NOT NULL,
	"type" text NOT NULL,
	CONSTRAINT "asset_evidence_source_metadata_label_uq" UNIQUE("asset_evidence_source_id","label"),
	CONSTRAINT "asset_evidence_source_metadata_type_ck" CHECK ("asset_evidence_source_metadata"."type" IN ('text', 'number', 'boolean', 'date', 'url'))
);
--> statement-breakpoint
ALTER TABLE "asset_evidence" DROP CONSTRAINT "asset_evidence_fk_exclusive_chk";--> statement-breakpoint
ALTER TABLE "asset_evidence_source_events" DROP CONSTRAINT "asset_evidence_source_events_field_ck";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" DROP CONSTRAINT "asset_evidence_sources_location_port_ck";--> statement-breakpoint
ALTER TABLE "asset_evidence_source_metadata" ADD CONSTRAINT "asset_evidence_source_metadata_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_evidence_source_metadata" ADD CONSTRAINT "asset_evidence_source_metadata_source_fk" FOREIGN KEY ("asset_evidence_source_id","tenant_id") REFERENCES "public"."asset_evidence_sources"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Where the source made an observation becomes its metadata, the port a finding held going to each of
-- its observations that named none.
INSERT INTO "asset_evidence_source_metadata" ("id", "tenant_id", "asset_evidence_source_id", "position", "label", "value", "type")
SELECT gen_random_uuid(), m."tenant_id", m."id", (row_number() OVER (PARTITION BY m."id" ORDER BY m."rank") - 1)::integer, m."label", m."value", m."type"
FROM (
  SELECT s."id", s."tenant_id", 1 AS "rank", 'Port' AS "label", coalesce(s."location_port", e."misconfiguration_port")::text AS "value", 'number' AS "type"
  FROM "asset_evidence_sources" s JOIN "asset_evidence" e ON e."id" = s."asset_evidence_id"
  WHERE coalesce(s."location_port", e."misconfiguration_port") IS NOT NULL
  UNION ALL
  SELECT s."id", s."tenant_id", 2, 'Protocol', btrim(s."location_protocol"), 'text' FROM "asset_evidence_sources" s WHERE btrim(s."location_protocol") <> ''
  UNION ALL
  SELECT s."id", s."tenant_id", 3, 'Path', btrim(s."location_path"), 'text' FROM "asset_evidence_sources" s WHERE btrim(s."location_path") <> ''
  UNION ALL
  SELECT s."id", s."tenant_id", 4, 'URL', btrim(s."location_url"), CASE WHEN btrim(s."location_url") ~* '^https?://' THEN 'url' ELSE 'text' END
  FROM "asset_evidence_sources" s WHERE btrim(s."location_url") <> ''
) m;--> statement-breakpoint
-- A journal line of a location field becomes a line of the metadata set: a value replaced reads as
-- removed, then added a microsecond later.
CREATE FUNCTION pg_temp.location_journal_record(field text, encoded text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN encoded IS NULL THEN NULL ELSE
    '{"label":' || to_json(CASE field WHEN 'location_port' THEN 'Port' WHEN 'location_protocol' THEN 'Protocol' WHEN 'location_path' THEN 'Path' ELSE 'URL' END)::text
    || ',"value":' || to_json(encoded::jsonb #>> '{}')::text
    || ',"type":' || to_json(CASE WHEN field = 'location_port' THEN 'number' WHEN field = 'location_url' AND (encoded::jsonb #>> '{}') ~* '^https?://' THEN 'url' ELSE 'text' END)::text
    || '}' END
$$;--> statement-breakpoint
INSERT INTO "asset_evidence_source_events" ("id", "tenant_id", "asset_evidence_source_id", "field", "old_value", "new_value", "user_id", "service_account_id", "observed_at", "handed_over_from", "created_at")
SELECT gen_random_uuid(), j."tenant_id", j."asset_evidence_source_id", 'metadata', NULL, pg_temp.location_journal_record(j."field", j."new_value"),
  j."user_id", j."service_account_id", j."observed_at", j."handed_over_from", j."created_at" + interval '1 microsecond'
FROM "asset_evidence_source_events" j
WHERE j."field" IN ('location_port', 'location_protocol', 'location_path', 'location_url') AND j."old_value" IS NOT NULL AND j."new_value" IS NOT NULL;--> statement-breakpoint
UPDATE "asset_evidence_source_events" SET
  "field" = 'metadata',
  "old_value" = pg_temp.location_journal_record("field", "old_value"),
  "new_value" = CASE WHEN "old_value" IS NULL THEN pg_temp.location_journal_record("field", "new_value") END
WHERE "field" IN ('location_port', 'location_protocol', 'location_path', 'location_url');--> statement-breakpoint
ALTER TABLE "asset_evidence" DROP COLUMN "misconfiguration_port";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" DROP COLUMN "location_port";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" DROP COLUMN "location_protocol";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" DROP COLUMN "location_path";--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" DROP COLUMN "location_url";--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD CONSTRAINT "asset_evidence_fk_exclusive_chk" CHECK (("asset_evidence"."cve_id" IS NOT NULL AND "asset_evidence"."mitre_technique_id" IS NULL AND "asset_evidence"."expectation_type" IS NULL AND "asset_evidence"."misconfiguration_check" IS NULL AND "asset_evidence"."misconfiguration_kind" IS NULL AND num_nonnulls("asset_evidence"."attack_capability_id", "asset_evidence"."attack_function", "asset_evidence"."attack_technique", "asset_evidence"."attack_procedure_id", "asset_evidence"."check_name") = 0)
    OR ("asset_evidence"."cve_id" IS NULL AND "asset_evidence"."mitre_technique_id" IS NOT NULL AND "asset_evidence"."expectation_type" IS NOT NULL AND "asset_evidence"."misconfiguration_check" IS NULL AND "asset_evidence"."misconfiguration_kind" IS NULL AND num_nonnulls("asset_evidence"."attack_capability_id", "asset_evidence"."attack_function", "asset_evidence"."attack_technique", "asset_evidence"."attack_procedure_id", "asset_evidence"."check_name") = 0)
    OR ("asset_evidence"."cve_id" IS NULL AND "asset_evidence"."mitre_technique_id" IS NULL AND "asset_evidence"."expectation_type" IS NULL AND "asset_evidence"."misconfiguration_check" IS NOT NULL AND "asset_evidence"."misconfiguration_kind" IS NOT NULL AND num_nonnulls("asset_evidence"."attack_capability_id", "asset_evidence"."attack_function", "asset_evidence"."attack_technique", "asset_evidence"."attack_procedure_id", "asset_evidence"."check_name") = 0)
    OR (num_nonnulls("asset_evidence"."cve_id", "asset_evidence"."mitre_technique_id", "asset_evidence"."expectation_type", "asset_evidence"."misconfiguration_check", "asset_evidence"."misconfiguration_kind", "asset_evidence"."misconfiguration_detail", "asset_evidence"."check_name") = 0
      AND "asset_evidence"."attack_capability_id" IS NOT NULL
      AND ("asset_evidence"."attack_technique" IS NULL OR "asset_evidence"."attack_function" IS NOT NULL)
      AND ("asset_evidence"."attack_procedure_id" IS NULL OR "asset_evidence"."attack_technique" IS NOT NULL))
    OR (num_nonnulls("asset_evidence"."cve_id", "asset_evidence"."mitre_technique_id", "asset_evidence"."expectation_type", "asset_evidence"."misconfiguration_check", "asset_evidence"."misconfiguration_kind", "asset_evidence"."misconfiguration_detail", "asset_evidence"."attack_capability_id", "asset_evidence"."attack_function", "asset_evidence"."attack_technique", "asset_evidence"."attack_procedure_id") = 0
      AND "asset_evidence"."check_name" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "asset_evidence_source_events" ADD CONSTRAINT "asset_evidence_source_events_field_ck" CHECK ("asset_evidence_source_events"."field" IN ('status', 'result', 'reason', 'scope', 'sub_source', 'reads_version', 'installed_version', 'fixed_version', 'fix_available', 'reported_severity', 'severity_level', 'cvss_score', 'remediation', 'tags', 'reporting_product', 'reported_cwe_ids', 'source_injector_contract_id', 'scenario_name', 'software', 'effects', 'metadata'));--> statement-breakpoint
CREATE TRIGGER asset_evidence_source_metadata_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON asset_evidence_source_metadata
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();
