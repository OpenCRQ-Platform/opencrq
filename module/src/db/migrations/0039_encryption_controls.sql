-- Encryption becomes two controls, each with its post-quantum layer, on the rows they had: TLS becomes
-- DIT, TLS-PQC DIT-PQC, KMS DAR, and BKP-PQC, a layer of BKP, becomes DAR-PQC, a layer of DAR. Every
-- declaration, scope override, plan move and measurement rule follows its row. Each tenant that declared
-- the backup layer gets one event on DAR-PQC saying its level was carried over under its new control.
-- The rename of BKP-PQC comes last and marks the step done. A database the catalogue never seeded has
-- none of these rows, and its seed writes the new ones directly.
DO $$
DECLARE
  transit CONSTANT uuid := 'efa2cc03-c241-5be0-ba6a-cd5ed0901c5a';
  transit_layer CONSTANT uuid := '0b855a55-00f4-5cd3-a34d-301763adaf28';
  rest CONSTANT uuid := 'e5cb2cc4-9c83-56fc-9182-3f47ec395d10';
  rest_layer CONSTANT uuid := 'e5105f09-9e74-540a-a6c5-a63e8de1c438';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM control_capabilities WHERE id = rest_layer AND external_id = 'BKP-PQC') THEN
    RETURN;
  END IF;

  UPDATE control_capabilities SET external_id = 'DIT', name = 'Data in Transit Encryption' WHERE id = transit;
  UPDATE control_capabilities SET external_id = 'DIT-PQC' WHERE id = transit_layer;
  UPDATE control_capabilities SET external_id = 'DAR', name = 'Data at Rest Encryption and Key Management' WHERE id = rest;

  INSERT INTO control_capability_assessment_events
    (id, capability_id, tenant_id, organization_id, user_id, connector, type, old_strength, new_strength, old_coverage, new_coverage, created_at)
  SELECT gen_random_uuid(), rest_layer, a.tenant_id, NULL, NULL, 'catalogue', 'catalogue_move',
    a.strength_rung, a.strength_rung, a.coverage_bucket, a.coverage_bucket, now()
  FROM control_capability_assessments a
  WHERE a.capability_id = rest_layer;

  UPDATE control_capabilities SET external_id = 'DAR-PQC', name = 'Post-Quantum Key Protection', parent_id = rest WHERE id = rest_layer;
END;
$$;
