-- A finding naming an asset of another tenant would fail the new key on an unnamed row: name it first.
DO $$
DECLARE
  mismatched record;
BEGIN
  SELECT finding.id AS finding_id, finding.tenant_id AS finding_tenant, asset.tenant_id AS asset_tenant
    INTO mismatched
    FROM asset_evidence AS finding
    JOIN supporting_assets AS asset ON asset.id = finding.supporting_asset_id
   WHERE asset.tenant_id <> finding.tenant_id
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'asset_evidence % belongs to tenant % but its supporting asset belongs to tenant %',
      mismatched.finding_id, mismatched.finding_tenant, mismatched.asset_tenant;
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "asset_evidence" DROP CONSTRAINT "asset_evidence_supporting_asset_id_supporting_assets_id_fk";
--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD CONSTRAINT "asset_evidence_asset_tenant_fk" FOREIGN KEY ("supporting_asset_id","tenant_id") REFERENCES "public"."supporting_assets"("id","tenant_id") ON DELETE cascade ON UPDATE no action;
