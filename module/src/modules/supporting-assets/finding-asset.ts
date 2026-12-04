import type { RepositoryContext } from '../../registry';
import { and, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { supportingAssets } from './schema';

const aliasFindingAsset = () => alias(supportingAssets, 'finding_asset');

let findingAssetTable: ReturnType<typeof aliasFindingAsset> | undefined;

/**
 * The asset of a finding read through `views.assetEvidence`, read without the asset's own policies.
 * The finding's `supportingAssetMarkingPolicy` already keeps only the findings whose asset the reader
 * may read, and `asset_evidence_asset_tenant_fk` keeps the asset in the finding's tenant for the
 * origins it does not narrow, so the asset's view would filter the same assets a second time, which
 * PostgreSQL takes for an independent condition: it underestimates the rows by the share of the
 * assets each filter keeps, and on that estimate probes an index once per finding.
 *
 * Aliased on first call rather than at module scope: the repositories importing this module load on
 * the `modules` and `security/policies` import cycle, where `supportingAssets` can still be undefined.
 */
export const findingAsset = () => {
  findingAssetTable ??= aliasFindingAsset();
  return findingAssetTable;
};

/**
 * The only join `findingAsset` takes, spread into `innerJoin`: on the asset of the finding
 * `views.assetEvidence` admitted, never on an id read from anywhere else.
 *
 * `sortsOnAsset` names the tenant on both sides as well, for a page ordered on the asset's columns:
 * the planner then carries the finding's tenant over to the asset and walks its tenant-led indexes.
 * Elsewhere the tenant stays out, since the asset's tenant share would cut the estimate a second time.
 */
export const findingAssetJoin = (views: RepositoryContext['views'], options: { sortsOnAsset?: boolean } = {}) => {
  const onAsset = eq(findingAsset().id, views.assetEvidence.supportingAssetId);
  return [
    findingAsset(),
    options.sortsOnAsset ? and(onAsset, eq(findingAsset().tenantId, views.assetEvidence.tenantId))! : onAsset,
  ] as const;
};
