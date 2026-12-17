import { describe, expect, it } from 'vitest';
import { controlAssetCounts, filterControlAssets, protectedControlRows, toControlAssetFilter } from './control-assets-utils';

describe('controlAssetCounts and filterControlAssets', () => {
  const assets = [
    { result: 'failed' as const, counts: true, toComplete: null },
    { result: 'failed' as const, counts: true, toComplete: { action: 'exposure' as const } },
    { result: 'passed' as const, counts: true, toComplete: { action: 'link' as const } },
    { result: 'untested' as const, counts: true, toComplete: { action: 'link' as const } },
    { result: 'failed' as const, counts: false, toComplete: null },
  ];
  const figures = { untested: 7, protected: 12 };

  it('counts each result of the assets that count, those that do not, those to complete, and the figures the server holds', () => {
    expect(controlAssetCounts(assets, figures)).toEqual({ all: 4, failed: 2, expired: 0, untested: 7, passed: 1, does_not_count: 1, to_complete: 3, protected: 12 });
  });

  it('leaves the untested assets out of the default view, the assets that do not count staying in', () => {
    expect(filterControlAssets(assets, 'all')).toEqual([assets[0], assets[1], assets[2], assets[4]]);
  });

  it('keeps the assets of the result chosen, an asset whose findings do not count reading none of them', () => {
    expect(filterControlAssets(assets, 'failed')).toEqual([assets[0], assets[1]]);
    expect(filterControlAssets(assets, 'does_not_count')).toEqual([assets[4]]);
  });

  it('keeps, to complete, the assets missing something whatever their result', () => {
    expect(filterControlAssets(assets, 'to_complete')).toEqual([assets[1], assets[2], assets[3]]);
  });

  it('leaves the untested and protected views to the protected assets', () => {
    expect(filterControlAssets(assets, 'untested')).toEqual([]);
    expect(filterControlAssets(assets, 'protected')).toEqual([]);
  });
});

describe('protectedControlRows', () => {
  it('keeps what the list holds of a protected asset and reads one it does not hold bare', () => {
    const listed = { supportingAssetId: 'a', name: 'a', derivedName: null, result: 'failed' as const, counts: true, toComplete: null };
    const bare = (asset: { supportingAssetId: string, name: string | null, derivedName: string | null, result: 'failed' | 'untested' | 'passed' | 'expired' }) => ({ ...asset, counts: true, toComplete: null });
    const rows = protectedControlRows(
      [{ supportingAssetId: 'a', name: 'a', derivedName: null, result: 'failed' }, { supportingAssetId: 'b', name: 'b', derivedName: null, result: 'untested' }],
      [listed],
      bare,
    );
    expect(rows[0]).toBe(listed);
    expect(rows[1]).toEqual({ supportingAssetId: 'b', name: 'b', derivedName: null, result: 'untested', counts: true, toComplete: null });
  });
});

describe('toControlAssetFilter', () => {
  it('falls back to the default view for a value no filter names', () => {
    expect(toControlAssetFilter('expired')).toBe('expired');
    expect(toControlAssetFilter('to_complete')).toBe('to_complete');
    expect(toControlAssetFilter('does_not_count')).toBe('does_not_count');
    expect(toControlAssetFilter('to-complete')).toBe('all');
  });
});
