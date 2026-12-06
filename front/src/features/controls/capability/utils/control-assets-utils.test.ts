import { describe, expect, it } from 'vitest';
import { controlAssetCounts, filterControlAssets, isMeasuredControl, toControlAssetFilter } from './control-assets-utils';

describe('isMeasuredControl', () => {
  it('reads a control measured through one of its layers as measured', () => {
    expect(isMeasuredControl({ externalId: 'DIT', layers: [{ externalId: 'DIT-PQC' }] })).toBe(true);
  });

  it('reads a control no injector reads, itself or through a layer, as not measured', () => {
    expect(isMeasuredControl({ externalId: 'DAR', layers: [{ externalId: 'DAR-PQC' }] })).toBe(false);
    expect(isMeasuredControl({ externalId: 'EDR', layers: [] })).toBe(false);
  });
});

describe('controlAssetCounts and filterControlAssets', () => {
  const assets = [
    { verdict: 'failed' as const, toComplete: null },
    { verdict: 'failed' as const, toComplete: { action: 'exposure' as const } },
    { verdict: 'passed' as const, toComplete: { action: 'link' as const } },
  ];

  it('counts each verdict, the assets to complete and every asset', () => {
    expect(controlAssetCounts(assets)).toEqual({ all: 3, failed: 2, expired: 0, untested: 0, passed: 1, to_complete: 2 });
  });

  it('keeps the assets of the verdict chosen, every one for all', () => {
    expect(filterControlAssets(assets, 'failed')).toHaveLength(2);
    expect(filterControlAssets(assets, 'all')).toHaveLength(3);
  });

  it('keeps, to complete, the assets missing something whatever their verdict', () => {
    expect(filterControlAssets(assets, 'to_complete')).toEqual([assets[1], assets[2]]);
  });
});

describe('toControlAssetFilter', () => {
  it('falls back to every asset for a value no filter names', () => {
    expect(toControlAssetFilter('expired')).toBe('expired');
    expect(toControlAssetFilter('to_complete')).toBe('to_complete');
    expect(toControlAssetFilter('to-complete')).toBe('all');
  });
});
