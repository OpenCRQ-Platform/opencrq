import { describe, expect, it } from 'vitest';
import type { FixAssetScenarioRow } from './misconfiguration-reading-utils';
import { fixGainTotalOf, rerunLinkOf, testLinkOf, testReadingOf } from './misconfiguration-reading-utils';

const row = (gain: FixAssetScenarioRow['gain']): Pick<FixAssetScenarioRow, 'gain'> => ({ gain });

const amount = (mean: number): FixAssetScenarioRow['gain'] => ({ state: 'amount', mean, p10: null, p90: null, failingAssets: 2 });

describe('testReadingOf', () => {
  it('drops the endpoint the injector opens its line with', () => {
    expect(testReadingOf('portal.example:443: key exchange negotiated X25519 only, X25519MLKEM768 not offered'))
      .toBe('key exchange negotiated X25519 only, X25519MLKEM768 not offered');
    expect(testReadingOf('[2001:db8::1]:8443: TLS 1.3 not supported')).toBe('TLS 1.3 not supported');
  });

  it('keeps a line that names no endpoint as it is', () => {
    expect(testReadingOf('not checked (no TLS service answered)')).toBe('not checked (no TLS service answered)');
  });
});

describe('fixGainTotalOf', () => {
  it('sums the priced shares and counts their scenarios, whatever the other rows say', () => {
    expect(fixGainTotalOf([row(amount(310_000)), row({ state: 'not-computed' }), row(amount(85_000))]))
      .toEqual({ state: 'amount', mean: 395_000, scenarios: 2 });
  });

  it('gives the most telling reading of the rows when none is priced', () => {
    expect(fixGainTotalOf([row({ state: 'zero', failingAssets: 2 }), row({ state: 'not-computed' })])).toEqual({ state: 'zero' });
    expect(fixGainTotalOf([row({ state: 'none-failing' }), row({ state: 'no-ale' })])).toEqual({ state: 'none-failing' });
    expect(fixGainTotalOf([row({ state: 'no-ale' })])).toEqual({ state: 'not-computed' });
  });

  it('reads none when the asset carries no scenario or the fix moves no figure', () => {
    expect(fixGainTotalOf([])).toEqual({ state: 'none' });
    expect(fixGainTotalOf([row({ state: 'no-rule' }), row({ state: 'asset-passes' }), row({ state: 'not-measured' })])).toEqual({ state: 'none' });
  });
});

describe('OpenAEV links of a misconfiguration', () => {
  const links = { scenario: 'scenario', simulation: 'simulation', inject: 'inject', finding: 'finding' };

  it('opens the test at its inject and reruns it from its scenario', () => {
    expect(testLinkOf(links)).toBe('inject');
    expect(rerunLinkOf(links)).toBe('scenario');
  });

  it('falls back on what a link can be built for', () => {
    expect(testLinkOf({ finding: 'finding' })).toBe('finding');
    expect(rerunLinkOf({ simulation: 'simulation', inject: 'inject' })).toBe('simulation');
    expect(rerunLinkOf({ inject: 'inject' })).toBe('inject');
    expect(rerunLinkOf({ finding: 'finding' })).toBeNull();
  });
});
