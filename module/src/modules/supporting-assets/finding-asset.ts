import type { RepositoryContext } from '../../registry';
import { and, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { supportingAssets } from './schema';

const aliasFindingAsset = () => alias(supportingAssets, 'finding_asset');

let findingAssetTable: ReturnType<typeof aliasFindingAsset> | undefined;

/**
 * The asset of a finding read through `views.assetEvidence`, without the asset's own policies, and
 * the only join that reaches it, spread into `innerJoin`: on the asset that finding names. It holds
 * because the finding's policies check its asset and `asset_evidence_asset_tenant_fk` keeps the
 * asset in the finding's tenant, both pinned by `tenancy-conventions.test.ts`.
 *
 * `sortsOnAsset` names the tenant on both sides as well, for a page ordered on the asset's columns,
 * so the sort walks the asset's tenant-led indexes.
 *
 * Aliased on first call rather than at module scope: the repositories importing this module load on
 * the `modules` and `security/policies` import cycle, where `supportingAssets` can still be undefined.
 */
export const findingAsset = (views: RepositoryContext['views'], options: { sortsOnAsset?: boolean } = {}) => {
  findingAssetTable ??= aliasFindingAsset();
  const asset = findingAssetTable;
  const onAsset = eq(asset.id, views.assetEvidence.supportingAssetId);
  return {
    asset,
    join: [asset, options.sortsOnAsset ? and(onAsset, eq(asset.tenantId, views.assetEvidence.tenantId))! : onAsset] as const,
  };
};
