-- Default rows only: a rule a tenant created keeps its kind and its control.
DO $$
DECLARE
  layer uuid := (SELECT id FROM control_capabilities WHERE external_id = 'DIT-PQC');
BEGIN
  DELETE FROM measurement_rules
  WHERE is_default AND type = 'misconfiguration' AND misconfiguration_check = 'tls-pqc'
    AND misconfiguration_kind IN ('ca_on_p256', 'key_below_transition_floor');

  IF layer IS NULL THEN
    RETURN;
  END IF;

  -- A tenant's own rule already counting no TLS 1.3 against the layer holds the slot of
  -- `measurement_rules_misconfiguration_idx` the default would move into.
  DELETE FROM measurement_rules d
  WHERE d.is_default AND d.type = 'misconfiguration' AND d.misconfiguration_check = 'tls-pqc'
    AND d.misconfiguration_kind = 'no_tls13' AND d.capability_id <> layer
    AND EXISTS (
      SELECT 1 FROM measurement_rules o
      WHERE o.tenant_id = d.tenant_id AND o.type = 'misconfiguration' AND o.misconfiguration_check = 'tls-pqc'
        AND o.misconfiguration_kind = 'no_tls13' AND o.capability_id = layer
    );

  UPDATE measurement_rules SET capability_id = layer, updated_at = now()
  WHERE is_default AND type = 'misconfiguration' AND misconfiguration_check = 'tls-pqc'
    AND misconfiguration_kind = 'no_tls13' AND capability_id <> layer;
END;
$$;
