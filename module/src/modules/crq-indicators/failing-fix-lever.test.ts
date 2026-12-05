import { describe, expect, it } from 'vitest';
import { failingFixAmount, failingFixLever, fixAssetShare } from './failing-fix-lever';

const priced = { withoutAle: false };

describe('failingFixLever', () => {
  it('reads the run row as an amount', () => {
    expect(failingFixLever({ row: { failingAssets: 4, mean: 800, p10: 100, p90: 2000 }, source: priced }))
      .toEqual({ state: 'amount', failingAssets: 4, mean: 800, p10: 100, p90: 2000 });
  });

  it('reads a lever worth nothing as zero', () => {
    expect(failingFixLever({ row: { failingAssets: 2, mean: 0, p10: 0, p90: 0 }, source: priced })).toEqual({ state: 'zero', failingAssets: 2 });
  });

  it('tells a run that counted no failing asset from one that never computed the levers', () => {
    expect(failingFixLever({ row: null, source: priced })).toEqual({ state: 'none-failing' });
    expect(failingFixLever({ row: null, source: null })).toEqual({ state: 'not-computed' });
  });

  it('reads a run without an annual loss as having priced nothing', () => {
    expect(failingFixLever({ row: { failingAssets: 2, mean: null, p10: null, p90: null }, source: { withoutAle: true } })).toEqual({ state: 'no-ale' });
  });
});

describe('fixAssetShare', () => {
  it('divides the lever and its spread by the failing assets the run counted', () => {
    expect(fixAssetShare({ state: 'amount', failingAssets: 4, mean: 800, p10: 100, p90: null }))
      .toEqual({ state: 'amount', failingAssets: 4, mean: 200, p10: 25, p90: null });
  });

  it('gives no share to an asset that passes the check, whatever the lever', () => {
    expect(fixAssetShare({ state: 'amount', failingAssets: 4, mean: 800, p10: 100, p90: null }, true)).toEqual({ state: 'asset-passes' });
    expect(fixAssetShare({ state: 'not-computed' }, true)).toEqual({ state: 'asset-passes' });
    expect(failingFixAmount({ state: 'asset-passes' })).toBe(0);
  });

  it('keeps every other state as it is', () => {
    expect(fixAssetShare({ state: 'zero', failingAssets: 3 })).toEqual({ state: 'zero', failingAssets: 3 });
    expect(fixAssetShare({ state: 'none-failing' })).toEqual({ state: 'none-failing' });
  });

  it('orders by the amount, nothing priced counting as 0', () => {
    expect(failingFixAmount({ state: 'amount', failingAssets: 1, mean: 50, p10: null, p90: null })).toBe(50);
    expect(failingFixAmount({ state: 'not-computed' })).toBe(0);
  });
});
