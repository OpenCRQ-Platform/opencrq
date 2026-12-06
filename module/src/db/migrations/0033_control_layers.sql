ALTER TABLE "control_capabilities" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "control_capabilities" ADD CONSTRAINT "control_capabilities_parent_id_control_capabilities_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."control_capabilities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "control_capabilities_parent_idx" ON "control_capabilities" USING btree ("parent_id");--> statement-breakpoint
ALTER TABLE "control_capabilities" ADD CONSTRAINT "control_capabilities_parent_not_self_ck" CHECK ("control_capabilities"."parent_id" <> "control_capabilities"."id");--> statement-breakpoint
CREATE FUNCTION control_capabilities_one_layer_level() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.parent_id IS NOT NULL AND EXISTS (SELECT 1 FROM control_capabilities WHERE id = NEW.parent_id AND parent_id IS NOT NULL) THEN
    RAISE EXCEPTION 'control % cannot be a layer of %, itself a layer', NEW.id, NEW.parent_id;
  END IF;
  IF NEW.parent_id IS NOT NULL AND EXISTS (SELECT 1 FROM control_capabilities WHERE parent_id = NEW.id) THEN
    RAISE EXCEPTION 'control % has layers, so it cannot be a layer', NEW.id;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER control_capabilities_one_layer_level BEFORE INSERT OR UPDATE OF parent_id ON control_capabilities FOR EACH ROW EXECUTE FUNCTION control_capabilities_one_layer_level();--> statement-breakpoint
-- The post-quantum control splits into the TLS-PQC layer of TLS, which keeps its row, and the
-- BKP-PQC layer of BKP. A database whose row still reads PQC carries each tenant's declaration over
-- once: L0, L1 and L3 stay, L2 reads as L1 on TLS-PQC, and L2 or L3 also gives BKP-PQC L2 at the same
-- coverage. The rename to TLS-PQC comes last and marks the step done. A database the catalogue never
-- seeded has no such row, and its seed writes the layers directly.
DO $$
DECLARE
  former CONSTANT uuid := '0b855a55-00f4-5cd3-a34d-301763adaf28';
  traffic CONSTANT uuid := 'efa2cc03-c241-5be0-ba6a-cd5ed0901c5a';
  backup CONSTANT uuid := '1d301be1-6a8e-554c-abb7-2fb5b9521d7b';
  backup_layer CONSTANT uuid := 'e5105f09-9e74-540a-a6c5-a63e8de1c438';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM control_capabilities WHERE id = former AND external_id = 'PQC') THEN
    RETURN;
  END IF;

  -- The boot's catalogue seed writes the rest of the row.
  INSERT INTO control_capabilities (id, external_id, name, description, domain, position, parent_id)
  VALUES (backup_layer, 'BKP-PQC', 'Post-Quantum Backup Key Protection',
    'Keys of exported backups and archives protected by a post-quantum mechanism.',
    'data', (SELECT position FROM control_capabilities WHERE id = backup), backup)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO control_capability_assessment_events
    (id, capability_id, tenant_id, organization_id, user_id, connector, type, old_strength, new_strength, old_coverage, new_coverage, created_at)
  SELECT gen_random_uuid(), former, a.tenant_id, NULL, NULL, 'catalogue', 'catalogue_split',
    a.strength_rung, CASE WHEN a.strength_rung = 'L2' THEN 'L1' ELSE a.strength_rung END, a.coverage_bucket, a.coverage_bucket, now()
  FROM control_capability_assessments a
  WHERE a.capability_id = former;

  INSERT INTO control_capability_assessments (id, capability_id, tenant_id, strength_rung, coverage_bucket, strength_mode, coverage_mode, coverage_basis)
  SELECT gen_random_uuid(), backup_layer, a.tenant_id, 'L2', a.coverage_bucket, 'manual', 'manual', 'declared'
  FROM control_capability_assessments a
  WHERE a.capability_id = former AND a.strength_rung IN ('L2', 'L3')
  ON CONFLICT (capability_id, tenant_id) DO NOTHING;

  INSERT INTO control_capability_assessment_events
    (id, capability_id, tenant_id, organization_id, user_id, connector, type, old_strength, new_strength, old_coverage, new_coverage, created_at)
  SELECT gen_random_uuid(), backup_layer, a.tenant_id, NULL, NULL, 'catalogue', 'catalogue_split', NULL, 'L2', NULL, a.coverage_bucket, now()
  FROM control_capability_assessments a
  WHERE a.capability_id = former AND a.strength_rung IN ('L2', 'L3');

  -- A scope keeps the posture it resolved to: BKP-PQC gets an override wherever the scope's resolved
  -- level gives the backup layer another posture than the tenant's declaration does.
  INSERT INTO control_capability_scope_overrides (id, organization_id, capability_id, strength_rung, coverage_bucket, comment)
  SELECT gen_random_uuid(), o.organization_id, backup_layer,
    CASE WHEN wanted.strength IS DISTINCT FROM declared.strength THEN wanted.strength END,
    CASE WHEN wanted.strength = 'L2' AND wanted.coverage IS DISTINCT FROM declared.coverage THEN wanted.coverage END,
    o.comment
  FROM control_capability_scope_overrides o
  JOIN organizations org ON org.id = o.organization_id
  LEFT JOIN control_capability_assessments t ON t.capability_id = former AND t.tenant_id = org.tenant_id
  CROSS JOIN LATERAL (SELECT
    CASE WHEN coalesce(o.strength_rung, t.strength_rung, 'L0') IN ('L2', 'L3') THEN 'L2' ELSE 'L0' END AS strength,
    coalesce(o.coverage_bucket, t.coverage_bucket, 'L0') AS coverage) wanted
  CROSS JOIN LATERAL (SELECT
    CASE WHEN t.strength_rung IN ('L2', 'L3') THEN 'L2' ELSE 'L0' END AS strength,
    CASE WHEN t.strength_rung IN ('L2', 'L3') THEN t.coverage_bucket ELSE 'L0' END AS coverage) declared
  WHERE o.capability_id = former
    AND (wanted.strength IS DISTINCT FROM declared.strength
      OR (wanted.strength = 'L2' AND wanted.coverage IS DISTINCT FROM declared.coverage))
  ON CONFLICT (organization_id, capability_id) DO NOTHING;

  UPDATE control_capability_assessments SET strength_rung = 'L1' WHERE capability_id = former AND strength_rung = 'L2';
  UPDATE control_capability_scope_overrides SET strength_rung = 'L1' WHERE capability_id = former AND strength_rung = 'L2';
  UPDATE treatment_plan_moves SET target_strength_rung = 'L1' WHERE capability_id = former AND target_strength_rung = 'L2';

  UPDATE control_capabilities SET external_id = 'TLS-PQC', parent_id = traffic WHERE id = former;
END;
$$;
