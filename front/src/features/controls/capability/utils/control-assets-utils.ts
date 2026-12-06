import type { ControlAssetVerdict } from '@app/module/client';
import { measuredCheckOf } from '@app/module/client';
import type { ControlAssetFilter } from '../control-assets-list-search';
import { CONTROL_ASSET_FILTERS } from '../control-assets-list-search';

/** Whether an injector reads the control, itself or through one of its layers: only then has it an Assets tab. */
export const isMeasuredControl = (capability: { externalId: string, layers: ReadonlyArray<{ externalId: string }> }): boolean =>
  [capability.externalId, ...capability.layers.map((layer) => layer.externalId)].some((externalId) => measuredCheckOf(externalId) !== null);

/** How many assets each verdict filter leaves, `all` included. */
export const controlAssetCounts = (assets: ReadonlyArray<{ verdict: ControlAssetVerdict }>): Record<ControlAssetFilter, number> => {
  const counts: Record<ControlAssetFilter, number> = { all: assets.length, failed: 0, expired: 0, untested: 0, passed: 0 };
  for (const { verdict } of assets) {
    counts[verdict] += 1;
  }
  return counts;
};

export const filterControlAssets = <Asset extends { verdict: ControlAssetVerdict }>(assets: ReadonlyArray<Asset>, filter: ControlAssetFilter): Array<Asset> =>
  (filter === 'all' ? [...assets] : assets.filter((asset) => asset.verdict === filter));

/** The verdict filters in the order they read, the assets to act on first. */
export const CONTROL_ASSET_FILTER_ORDER: ReadonlyArray<ControlAssetFilter> = ['all', 'failed', 'untested', 'expired', 'passed'];

export const toControlAssetFilter = (value: string): ControlAssetFilter => CONTROL_ASSET_FILTERS.find((filter) => filter === value) ?? 'all';
