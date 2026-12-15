ALTER TABLE "measurement_rules" DISABLE TRIGGER "measurement_rules_notify_data_changed";--> statement-breakpoint
ALTER TABLE "asset_evidence_source_effects" DISABLE TRIGGER "asset_evidence_source_effects_notify_data_changed";--> statement-breakpoint
SELECT set_config('app.mapping_cause', 'carried_over', true);--> statement-breakpoint
-- What the connector declares for each tls-pqc check and defence family today, pinned to its code by the migration test.
INSERT INTO "asset_evidence_source_effects" ("id", "tenant_id", "asset_evidence_source_id", "capability_id", "technique_external_id", "function", "measures", "reach")
SELECT gen_random_uuid(), s."tenant_id", s."id", c."id", v."technique", v."function", v."measures", v."reach"
FROM "asset_evidence_sources" s
JOIN "asset_evidence" e ON e."id" = s."asset_evidence_id" AND e."tenant_id" = s."tenant_id"
JOIN "finding_definitions" d ON d."id" = e."definition_id" AND d."tenant_id" = e."tenant_id"
JOIN (VALUES
  ('hybrid_key_exchange', 'DIT-PQC', NULL, NULL, true, 0.8::double precision),
  ('hybrid_key_exchange', 'DIT-PQC', 'T1040', 'renders_unusable', false, NULL),
  ('hybrid_key_exchange', 'DIT-PQC', 'T1557', 'renders_unusable', false, NULL),
  ('hybrid_key_exchange', 'DIT-PQC', 'T1020.001', 'renders_unusable', false, NULL),
  ('tls13_supported', 'DIT-PQC', NULL, NULL, true, 0.8),
  ('tls13_supported', 'DIT-PQC', 'T1040', 'renders_unusable', false, NULL),
  ('tls13_supported', 'DIT-PQC', 'T1557', 'renders_unusable', false, NULL),
  ('legacy_protocol_refused', 'DIT-PQC', NULL, NULL, true, 0.8),
  ('legacy_protocol_refused', 'DIT', NULL, NULL, false, NULL),
  ('legacy_protocol_refused', 'DIT', 'T1557', 'prevent', false, NULL),
  ('certificate_not_weak', 'DIT-PQC', NULL, NULL, true, 0.8),
  ('certificate_not_weak', 'DIT', NULL, NULL, false, NULL),
  ('certificate_not_weak', 'DIT', 'T1557', 'prevent', false, NULL),
  ('ca_off_p256', 'DIT-PQC', NULL, NULL, true, 0.8),
  ('key_above_transition_floor', 'DIT-PQC', NULL, NULL, true, 0.8)
) AS v ("code", "control", "technique", "function", "measures", "reach") ON v."code" = d."identifier"
JOIN "control_capabilities" c ON c."external_id" = v."control"
WHERE s."source" = 'openaev' AND s."sub_source" = 'tls-pqc' AND s."status" = 'open' AND d."kind" = 'expectation'
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "asset_evidence_source_effects" ("id", "tenant_id", "asset_evidence_source_id", "capability_id")
SELECT gen_random_uuid(), s."tenant_id", s."id", c."id"
FROM "asset_evidence_sources" s
JOIN "asset_evidence" e ON e."id" = s."asset_evidence_id" AND e."tenant_id" = s."tenant_id"
JOIN "finding_definitions" d ON d."id" = e."definition_id" AND d."tenant_id" = e."tenant_id"
JOIN (VALUES
  ('EDR', 'EDR'), ('EDR', 'OSH'),
  ('XDR', 'EDR'), ('XDR', 'NDR'), ('XDR', 'SEG'),
  ('SIEM', 'SIEM'),
  ('NDR', 'NDR'), ('NDR', 'IPS'),
  ('ISPM', 'IDP'), ('ISPM', 'IGA'),
  ('LLM_FIREWALL', 'AIGW'),
  ('AI_GATEWAY', 'AIGW')
) AS v ("family", "control") ON v."family" = d."tests_family"
JOIN "control_capabilities" c ON c."external_id" = v."control"
WHERE s."source" = 'openaev' AND s."status" = 'open' AND d."kind" = 'expectation'
ON CONFLICT DO NOTHING;--> statement-breakpoint
DELETE FROM "measurement_rules" WHERE "is_default";--> statement-breakpoint
SELECT set_config('app.mapping_cause', '', true);--> statement-breakpoint
ALTER TABLE "asset_evidence_source_effects" ENABLE TRIGGER "asset_evidence_source_effects_notify_data_changed";--> statement-breakpoint
ALTER TABLE "measurement_rules" ENABLE TRIGGER "measurement_rules_notify_data_changed";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP COLUMN "is_default";
