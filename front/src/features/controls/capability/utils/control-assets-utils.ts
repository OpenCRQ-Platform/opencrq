import type { ControlAssetVerdict } from '@app/module/client';
import type { ControlAssetFilter } from '../control-assets-list-search';
import { CONTROL_ASSET_FILTERS } from '../control-assets-list-search';

/** What an asset of the list says for the filters; `counts` is false for an asset whose findings count for nothing. */
interface FilteredAsset {
  result: ControlAssetVerdict,
  counts: boolean,
  toComplete: unknown,
}

/** An untested asset is left out of the default view: only the Untested view lists the assets no counted finding reaches. */
const isShownByDefault = (asset: FilteredAsset): boolean => !asset.counts || asset.result !== 'untested';

/**
 * How many assets each filter leaves. `untested` and `protected` are read by the server over every
 * protected asset, which the list alone does not hold.
 */
export const controlAssetCounts = (
  assets: ReadonlyArray<FilteredAsset>,
  protectedFigures: { untested: number, protected: number },
): Record<ControlAssetFilter, number> => {
  const counts: Record<ControlAssetFilter, number> = {
    all: 0, failed: 0, expired: 0, untested: protectedFigures.untested, passed: 0, does_not_count: 0, to_complete: 0, protected: protectedFigures.protected,
  };
  for (const asset of assets) {
    if (isShownByDefault(asset)) {
      counts.all += 1;
    }
    if (!asset.counts) {
      counts.does_not_count += 1;
    } else if (asset.result !== 'untested') {
      counts[asset.result] += 1;
    }
    if (asset.toComplete !== null) {
      counts.to_complete += 1;
    }
  }
  return counts;
};

/** The assets the list holds that a filter keeps; `untested` and `protected` read the protected assets instead. */
export const filterControlAssets = <Asset extends FilteredAsset>(assets: ReadonlyArray<Asset>, filter: ControlAssetFilter): Array<Asset> => {
  switch (filter) {
    case 'all': return assets.filter(isShownByDefault);
    case 'to_complete': return assets.filter((asset) => asset.toComplete !== null);
    case 'does_not_count': return assets.filter((asset) => !asset.counts);
    case 'untested':
    case 'protected': return [];
    case 'failed':
    case 'expired':
    case 'passed': return assets.filter((asset) => asset.counts && asset.result === filter);
  }
};

/**
 * The protected assets as rows: each with what the list holds of it, or nothing but its result for an
 * asset no counted finding, scenario or missing piece brought into the list.
 */
export const protectedControlRows = <Asset extends FilteredAsset & { supportingAssetId: string }>(
  protectedAssets: ReadonlyArray<{ supportingAssetId: string, name: string | null, derivedName: string | null, result: ControlAssetVerdict }>,
  assets: ReadonlyArray<Asset>,
  bare: (asset: { supportingAssetId: string, name: string | null, derivedName: string | null, result: ControlAssetVerdict }) => Asset,
): Array<Asset> => {
  const listed = new Map(assets.map((asset) => [asset.supportingAssetId, asset]));
  return protectedAssets.map((asset) => listed.get(asset.supportingAssetId) ?? bare(asset));
};

/** The filters in the order they read, the assets to act on first among the verdicts. */
export const CONTROL_ASSET_FILTER_ORDER: ReadonlyArray<ControlAssetFilter> = ['all', 'failed', 'expired', 'passed', 'untested', 'does_not_count', 'to_complete'];

export const toControlAssetFilter = (value: string): ControlAssetFilter => CONTROL_ASSET_FILTERS.find((filter) => filter === value) ?? 'all';

/** The key OpenAEV holds an endpoint by, as the assets list looks it up: its source reference. */
export const openaevAssetKey = (endpoint: { assetId: string } | null): string | null =>
  (endpoint === null ? null : `openaev:${endpoint.assetId}`);
