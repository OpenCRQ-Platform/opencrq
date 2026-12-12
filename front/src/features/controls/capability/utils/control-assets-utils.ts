import type { ControlAssetVerdict } from '@app/module/client';
import { measuredCheckOf } from '@app/module/client';
import type { ControlAssetFilter } from '../control-assets-list-search';
import { CONTROL_ASSET_FILTERS } from '../control-assets-list-search';

interface FilteredAsset {
  result: ControlAssetVerdict,
  toComplete: unknown,
}

/** Whether an injector reads the control, itself or through one of its layers: only then has it an Assets tab. */
export const isMeasuredControl = (capability: { externalId: string, layers: ReadonlyArray<{ externalId: string }> }): boolean =>
  [capability.externalId, ...capability.layers.map((layer) => layer.externalId)].some((externalId) => measuredCheckOf(externalId) !== null);

/** How many assets each filter leaves, `all` included. */
export const controlAssetCounts = (assets: ReadonlyArray<FilteredAsset>): Record<ControlAssetFilter, number> => {
  const counts: Record<ControlAssetFilter, number> = { all: assets.length, failed: 0, expired: 0, untested: 0, passed: 0, to_complete: 0 };
  for (const { result, toComplete } of assets) {
    counts[result] += 1;
    if (toComplete !== null) {
      counts.to_complete += 1;
    }
  }
  return counts;
};

export const filterControlAssets = <Asset extends FilteredAsset>(assets: ReadonlyArray<Asset>, filter: ControlAssetFilter): Array<Asset> => {
  if (filter === 'all') {
    return [...assets];
  }
  if (filter === 'to_complete') {
    return assets.filter((asset) => asset.toComplete !== null);
  }
  return assets.filter((asset) => asset.result === filter);
};

/** The filters in the order they read, the assets to act on first among the verdicts. */
export const CONTROL_ASSET_FILTER_ORDER: ReadonlyArray<ControlAssetFilter> = ['all', 'failed', 'untested', 'expired', 'passed', 'to_complete'];

export const toControlAssetFilter = (value: string): ControlAssetFilter => CONTROL_ASSET_FILTERS.find((filter) => filter === value) ?? 'all';

/** The key OpenAEV holds an endpoint by, as the assets list looks it up: its source reference. */
export const openaevAssetKey = (endpoint: { assetId: string } | null): string | null =>
  (endpoint === null ? null : `openaev:${endpoint.assetId}`);
