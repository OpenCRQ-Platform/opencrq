ALTER TABLE "asset_evidence" DROP CONSTRAINT "asset_evidence_fk_exclusive_chk";--> statement-breakpoint
ALTER TABLE "finding_definitions" DROP CONSTRAINT "finding_definitions_attack_ck";--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD CONSTRAINT "asset_evidence_fk_exclusive_chk" CHECK (("asset_evidence"."cve_id" IS NOT NULL AND "asset_evidence"."mitre_technique_id" IS NULL AND "asset_evidence"."expectation_type" IS NULL AND "asset_evidence"."misconfiguration_check" IS NULL AND "asset_evidence"."misconfiguration_kind" IS NULL AND num_nonnulls("asset_evidence"."attack_capability_id", "asset_evidence"."attack_function", "asset_evidence"."attack_technique", "asset_evidence"."attack_procedure_id", "asset_evidence"."check_name") = 0)
    OR ("asset_evidence"."cve_id" IS NULL AND "asset_evidence"."mitre_technique_id" IS NOT NULL AND "asset_evidence"."expectation_type" IS NOT NULL AND "asset_evidence"."misconfiguration_check" IS NULL AND "asset_evidence"."misconfiguration_kind" IS NULL AND "asset_evidence"."check_name" IS NULL
      AND (num_nonnulls("asset_evidence"."attack_capability_id", "asset_evidence"."attack_function", "asset_evidence"."attack_technique", "asset_evidence"."attack_procedure_id") = 0
        OR ("asset_evidence"."attack_function" IS NOT NULL AND "asset_evidence"."attack_technique" IS NOT NULL)))
    OR ("asset_evidence"."cve_id" IS NULL AND "asset_evidence"."mitre_technique_id" IS NULL AND "asset_evidence"."expectation_type" IS NULL AND "asset_evidence"."misconfiguration_check" IS NOT NULL AND "asset_evidence"."misconfiguration_kind" IS NOT NULL AND num_nonnulls("asset_evidence"."attack_capability_id", "asset_evidence"."attack_function", "asset_evidence"."attack_technique", "asset_evidence"."attack_procedure_id", "asset_evidence"."check_name") = 0)
    OR (num_nonnulls("asset_evidence"."cve_id", "asset_evidence"."mitre_technique_id", "asset_evidence"."expectation_type", "asset_evidence"."misconfiguration_check", "asset_evidence"."misconfiguration_kind", "asset_evidence"."misconfiguration_detail", "asset_evidence"."attack_technique", "asset_evidence"."attack_procedure_id", "asset_evidence"."check_name") = 0
      AND "asset_evidence"."attack_capability_id" IS NOT NULL)
    OR (num_nonnulls("asset_evidence"."cve_id", "asset_evidence"."mitre_technique_id", "asset_evidence"."expectation_type", "asset_evidence"."misconfiguration_check", "asset_evidence"."misconfiguration_kind", "asset_evidence"."misconfiguration_detail", "asset_evidence"."attack_capability_id", "asset_evidence"."attack_function", "asset_evidence"."attack_technique", "asset_evidence"."attack_procedure_id") = 0
      AND "asset_evidence"."check_name" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "finding_definitions" ADD CONSTRAINT "finding_definitions_attack_ck" CHECK (("finding_definitions"."kind" = 'attack_simulation' OR num_nonnulls("finding_definitions"."attack_capability_id", "finding_definitions"."attack_function", "finding_definitions"."attack_technique", "finding_definitions"."attack_procedure_id", "finding_definitions"."attack_procedure_name") = 0)
    AND ("finding_definitions"."attack_technique" IS NULL OR "finding_definitions"."attack_function" IS NOT NULL)
    AND ("finding_definitions"."attack_procedure_id" IS NULL OR "finding_definitions"."attack_technique" IS NOT NULL)
    AND ("finding_definitions"."attack_procedure_id" IS NULL) = ("finding_definitions"."attack_procedure_name" IS NULL));--> statement-breakpoint
CREATE TEMPORARY TABLE "attack_cell_family_controls" ("family" text NOT NULL, "control" text NOT NULL, "ordinal" integer NOT NULL);--> statement-breakpoint
INSERT INTO "attack_cell_family_controls" VALUES
  ('EDR', 'EDR', 1), ('XDR', 'EDR', 1), ('XDR', 'NDR', 2), ('XDR', 'SEG', 3), ('SIEM', 'SIEM', 1), ('SOAR', 'SOC', 1),
  ('NDR', 'NDR', 1), ('NDR', 'IPS', 2), ('ISPM', 'IDP', 1), ('ISPM', 'IGA', 2), ('LLM_FIREWALL', 'AIGW', 1), ('AI_GATEWAY', 'AIGW', 1);--> statement-breakpoint
CREATE TEMPORARY TABLE "attack_cells" AS
SELECT e."id" AS "old_id", e."tenant_id", e."supporting_asset_id", e."mitre_technique_id", e."expectation_type",
  c."id" AS "capability_id", c."external_id" AS "control",
  CASE e."expectation_type" WHEN 'prevention' THEN 'prevent' ELSE 'detect' END AS "fn",
  t."external_id" AS "technique", t."name" AS "technique_name",
  row_number() OVER (PARTITION BY e."id" ORDER BY f."ordinal", c."external_id") AS "rank",
  NULL::uuid AS "definition_id", NULL::uuid AS "finding_id"
FROM "asset_evidence" e
JOIN "finding_definitions" d ON d."id" = e."definition_id" AND d."tenant_id" = e."tenant_id"
JOIN "mitre_techniques" t ON t."id" = e."mitre_technique_id"
LEFT JOIN "attack_cell_family_controls" f ON f."family" = e."security_platform_type"
LEFT JOIN "control_capabilities" c ON c."external_id" = f."control"
WHERE d."kind" = 'attack_simulation' AND e."attack_function" IS NULL;--> statement-breakpoint
INSERT INTO "finding_definitions" ("id", "tenant_id", "kind", "identifier", "name", "tests_techniques", "tests_function", "attack_capability_id", "attack_function", "attack_technique")
SELECT DISTINCT ON (c."tenant_id", coalesce(c."control", ''), c."fn", c."technique")
  gen_random_uuid(), c."tenant_id", 'attack_simulation', coalesce(c."control", '') || ':' || c."fn" || ':' || c."technique", c."technique_name",
  ARRAY[c."technique"], c."fn", c."capability_id", c."fn", c."technique"
FROM "attack_cells" c
ORDER BY c."tenant_id", coalesce(c."control", ''), c."fn", c."technique"
ON CONFLICT ("tenant_id", "kind", "identifier") DO NOTHING;--> statement-breakpoint
UPDATE "attack_cells" c SET "definition_id" = d."id"
FROM "finding_definitions" d
WHERE d."tenant_id" = c."tenant_id" AND d."kind" = 'attack_simulation'
  AND d."identifier" = coalesce(c."control", '') || ':' || c."fn" || ':' || c."technique";--> statement-breakpoint
INSERT INTO "asset_evidence" ("id", "supporting_asset_id", "tenant_id", "mitre_technique_id", "expectation_type", "attack_capability_id", "attack_function", "attack_technique",
  "definition_id", "security_platform_type", "evaluated_at", "source_scenario_id", "source_scenario_name", "user_id", "marking_refs", "created_at")
SELECT DISTINCT ON (c."supporting_asset_id", c."definition_id")
  gen_random_uuid(), c."supporting_asset_id", c."tenant_id", c."mitre_technique_id", c."expectation_type", c."capability_id", c."fn", c."technique",
  c."definition_id", coalesce(c."control", ''), e."evaluated_at", e."source_scenario_id", e."source_scenario_name", e."user_id", e."marking_refs", e."created_at"
FROM "attack_cells" c
JOIN "asset_evidence" e ON e."id" = c."old_id"
ORDER BY c."supporting_asset_id", c."definition_id", e."created_at", e."id"
ON CONFLICT ("supporting_asset_id", "definition_id") DO NOTHING;--> statement-breakpoint
UPDATE "attack_cells" c SET "finding_id" = e."id"
FROM "asset_evidence" e
WHERE e."supporting_asset_id" = c."supporting_asset_id" AND e."definition_id" = c."definition_id";--> statement-breakpoint
UPDATE "asset_evidence" n SET "evaluated_at" = m."evaluated_at"
FROM (
  SELECT c."finding_id", max(e."evaluated_at") AS "evaluated_at"
  FROM "attack_cells" c JOIN "asset_evidence" e ON e."id" = c."old_id"
  GROUP BY c."finding_id"
) m
WHERE n."id" = m."finding_id" AND m."evaluated_at" IS DISTINCT FROM n."evaluated_at";--> statement-breakpoint
CREATE TEMPORARY TABLE "attack_cell_observations" AS
SELECT s."id" AS "old_id", s."asset_evidence_id" AS "old_finding_id", c."rank",
  CASE WHEN c."rank" = 1 THEN s."id" ELSE gen_random_uuid() END AS "new_id",
  c."finding_id", c."capability_id", s."connector_id", s."source_finding_id" AS "old_source_finding_id", s."campaign_id",
  CASE WHEN s."source" = 'openaev' AND c."control" IS NOT NULL THEN s."source_finding_id" || ':' || c."control" ELSE s."source_finding_id" END AS "source_finding_id"
FROM "attack_cells" c
JOIN "asset_evidence_sources" s ON s."asset_evidence_id" = c."old_id";--> statement-breakpoint
INSERT INTO "asset_evidence_verdicts" ("id", "tenant_id", "asset_evidence_id", "connector_id", "source_finding_id", "is_exposed", "observed_at", "recorded_at", "campaign_id")
SELECT gen_random_uuid(), v."tenant_id", c."finding_id", v."connector_id",
  coalesce((
    SELECT o."source_finding_id" FROM "attack_cell_observations" o
    WHERE o."old_finding_id" = v."asset_evidence_id" AND o."rank" = c."rank"
      AND o."connector_id" IS NOT DISTINCT FROM v."connector_id" AND o."old_source_finding_id" IS NOT DISTINCT FROM v."source_finding_id"
    LIMIT 1
  ), v."source_finding_id"),
  v."is_exposed", v."observed_at", v."recorded_at", v."campaign_id"
FROM "asset_evidence_verdicts" v
JOIN "attack_cells" c ON c."old_id" = v."asset_evidence_id";--> statement-breakpoint
INSERT INTO "asset_evidence_sources" ("id", "tenant_id", "asset_evidence_id", "connector_id", "source_finding_id", "origin", "source", "status", "result", "observed_at",
  "created_by", "sub_source", "reads_version", "withdrawn_at", "scope", "is_exposed", "reason", "link", "campaign_id", "campaign_name", "reported_description",
  "reported_severity", "severity_level", "cvss_score", "remediation", "tags", "reported_cwe_ids", "installed_version", "fixed_version", "fix_available",
  "first_seen_at", "last_seen_at", "last_reported_at", "evaluated_at", "created_at", "updated_at")
SELECT o."new_id", s."tenant_id", o."finding_id", s."connector_id", o."source_finding_id", s."origin", s."source", s."status", s."result", s."observed_at",
  s."created_by", s."sub_source", s."reads_version", s."withdrawn_at", s."scope", s."is_exposed", s."reason", s."link", s."campaign_id", s."campaign_name", s."reported_description",
  s."reported_severity", s."severity_level", s."cvss_score", s."remediation", s."tags", s."reported_cwe_ids", s."installed_version", s."fixed_version", s."fix_available",
  s."first_seen_at", s."last_seen_at", s."last_reported_at", s."evaluated_at", s."created_at", s."updated_at"
FROM "attack_cell_observations" o
JOIN "asset_evidence_sources" s ON s."id" = o."old_id"
WHERE o."rank" > 1;--> statement-breakpoint
INSERT INTO "asset_evidence_source_software" ("id", "tenant_id", "asset_evidence_source_id", "vendor", "name", "version")
SELECT gen_random_uuid(), w."tenant_id", o."new_id", w."vendor", w."name", w."version"
FROM "attack_cell_observations" o JOIN "asset_evidence_source_software" w ON w."asset_evidence_source_id" = o."old_id"
WHERE o."rank" > 1;--> statement-breakpoint
INSERT INTO "asset_evidence_source_metadata" ("id", "tenant_id", "asset_evidence_source_id", "position", "label", "value", "type")
SELECT gen_random_uuid(), m."tenant_id", o."new_id", m."position", m."label", m."value", m."type"
FROM "attack_cell_observations" o JOIN "asset_evidence_source_metadata" m ON m."asset_evidence_source_id" = o."old_id"
WHERE o."rank" > 1;--> statement-breakpoint
INSERT INTO "asset_evidence_source_events" ("id", "tenant_id", "asset_evidence_source_id", "field", "old_value", "new_value", "user_id", "service_account_id", "observed_at", "handed_over_from", "created_at")
SELECT gen_random_uuid(), j."tenant_id", o."new_id", j."field", j."old_value", j."new_value", j."user_id", j."service_account_id", j."observed_at", j."handed_over_from", j."created_at"
FROM "attack_cell_observations" o JOIN "asset_evidence_source_events" j ON j."asset_evidence_source_id" = o."old_id"
WHERE o."rank" > 1;--> statement-breakpoint
INSERT INTO "asset_evidence_source_techniques" ("id", "tenant_id", "asset_evidence_source_id", "technique_external_id", "role")
SELECT gen_random_uuid(), x."tenant_id", o."new_id", x."technique_external_id", x."role"
FROM "attack_cell_observations" o JOIN "asset_evidence_source_techniques" x ON x."asset_evidence_source_id" = o."old_id"
WHERE o."rank" > 1;--> statement-breakpoint
INSERT INTO "observation_rule_effects" ("id", "tenant_id", "asset_evidence_source_id", "rule_id", "rule_name", "rule_mode", "capability_id", "technique_external_id", "function", "procedure_id", "technique_role", "measures", "reach")
SELECT gen_random_uuid(), r."tenant_id", o."new_id", r."rule_id", r."rule_name", r."rule_mode", r."capability_id", r."technique_external_id", r."function", r."procedure_id", r."technique_role", r."measures", r."reach"
FROM "attack_cell_observations" o JOIN "observation_rule_effects" r ON r."asset_evidence_source_id" = o."old_id"
WHERE o."rank" > 1;--> statement-breakpoint
INSERT INTO "asset_evidence_source_effects" ("id", "tenant_id", "asset_evidence_source_id", "capability_id", "technique_external_id", "function", "procedure_id", "technique_role", "measures", "reach")
SELECT gen_random_uuid(), x."tenant_id", o."new_id", x."capability_id", x."technique_external_id", x."function", x."procedure_id", x."technique_role", x."measures", x."reach"
FROM "attack_cell_observations" o JOIN "asset_evidence_source_effects" x ON x."asset_evidence_source_id" = o."old_id"
WHERE o."rank" > 1 AND x."capability_id" = o."capability_id";--> statement-breakpoint
INSERT INTO "openaev_pending_links" ("asset_evidence_source_id", "tenant_id", "connector_id", "openaev_tenant_id", "inject_id", "simulation_id", "finding_id", "findings_tab")
SELECT o."new_id", p."tenant_id", p."connector_id", p."openaev_tenant_id", p."inject_id", p."simulation_id", p."finding_id", p."findings_tab"
FROM "attack_cell_observations" o JOIN "openaev_pending_links" p ON p."asset_evidence_source_id" = o."old_id"
WHERE o."rank" > 1;--> statement-breakpoint
DELETE FROM "asset_evidence_source_effects" x
USING "attack_cell_observations" o
WHERE x."asset_evidence_source_id" = o."old_id" AND o."rank" = 1 AND x."capability_id" IS DISTINCT FROM o."capability_id";--> statement-breakpoint
UPDATE "asset_evidence_sources" s SET "asset_evidence_id" = o."finding_id", "source_finding_id" = o."source_finding_id"
FROM "attack_cell_observations" o
WHERE s."id" = o."old_id" AND o."rank" = 1;--> statement-breakpoint
INSERT INTO "asset_evidence_source_effects" ("id", "tenant_id", "asset_evidence_source_id", "capability_id", "measures")
SELECT gen_random_uuid(), s."tenant_id", o."new_id", o."capability_id", false
FROM "attack_cell_observations" o JOIN "asset_evidence_sources" s ON s."id" = o."new_id"
WHERE o."capability_id" IS NOT NULL
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "asset_evidence_history" ("id", "tenant_id", "asset_evidence_id", "state_changed_at", "observed_at", "state", "reason", "origin")
SELECT gen_random_uuid(), f."tenant_id", f."finding_id", now(), w."observed_at", w."state", w."reason", w."origin"
FROM (SELECT DISTINCT "tenant_id", "finding_id" FROM "attack_cells") f
CROSS JOIN LATERAL (
  SELECT
    CASE WHEN s."status" = 'open' AND s."result" IS DISTINCT FROM 'pass' THEN 'applicable' ELSE 'dismissed' END AS "state",
    CASE
      WHEN s."status" = 'open' AND s."result" IS DISTINCT FROM 'pass' THEN 'exposed'
      WHEN s."status" IN ('open', 'fixed') THEN 'not_exposed'
      ELSE 'no_longer_reported'
    END AS "origin",
    s."observed_at",
    CASE
      WHEN s."status" NOT IN ('open', 'fixed') THEN NULL
      WHEN s."reason" IS NULL OR nullif(trim(s."campaign_name"), '') IS NULL THEN s."reason"
      ELSE s."reason" || ' in campaign ' || trim(s."campaign_name")
    END AS "reason"
  FROM "asset_evidence_sources" s
  WHERE s."asset_evidence_id" = f."finding_id"
  ORDER BY
    (s."status" = 'open' AND s."result" IS DISTINCT FROM 'pass') DESC,
    (s."status" IN ('open', 'fixed')) DESC,
    CASE WHEN s."status" = 'open' AND s."result" IS DISTINCT FROM 'pass' THEN s."observed_at" END ASC,
    s."observed_at" DESC,
    s."id" DESC
  LIMIT 1
) w;--> statement-breakpoint
INSERT INTO "asset_evidence_history" ("id", "tenant_id", "asset_evidence_id", "state_changed_at", "observed_at", "state", "origin")
SELECT gen_random_uuid(), e."tenant_id", e."id", now(), now(), 'dismissed', 'no_longer_reported'
FROM "asset_evidence" e
WHERE e."id" IN (SELECT "old_id" FROM "attack_cells")
  AND e."current_state_origin" IS DISTINCT FROM 'user'
  AND e."current_state_origin" IS DISTINCT FROM 'no_longer_reported';--> statement-breakpoint
UPDATE "openaev_attack_observations" m SET "evidence_platform_types" = (
  SELECT array_agg(DISTINCT coalesce(c."external_id", '') ORDER BY coalesce(c."external_id", ''))
  FROM unnest(m."evidence_platform_types") AS reported("platform_type")
  LEFT JOIN "attack_cell_family_controls" f ON f."family" = reported."platform_type"
  LEFT JOIN "control_capabilities" c ON c."external_id" = f."control"
)
WHERE cardinality(m."evidence_platform_types") > 0;--> statement-breakpoint
DROP TABLE "attack_cell_observations";--> statement-breakpoint
DROP TABLE "attack_cells";--> statement-breakpoint
DROP TABLE "attack_cell_family_controls";
