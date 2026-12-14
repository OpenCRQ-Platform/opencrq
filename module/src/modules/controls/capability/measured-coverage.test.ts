import { describe, expect, it } from 'vitest';
import {
  countedCarriers,
  countMeasuredAssets,
  countMeasuredCarriers,
  measuredCheckOf,
  measuredCoverage,
  measuredCoverageOfWorld,
  measuredCoverageRange,
  measuredStrengthRung,
  ownFailingAssets,
  TLS_PQC_REACH,
  untestedAssets,
  withFailingFixed,
} from './measured-coverage';
import { testedEfficacy } from './tested-efficacy';

describe('measuredCoverage', () => {
  it('reads 10 assets, 6 tested of which 3 pass at a full reach, at 70 % declared as 58 %', () => {
    const counts = countMeasuredAssets([
      'passed', 'passed', 'passed', 'failed', 'failed', 'failed', null, null, null, null,
    ], 1);
    expect(counts).toEqual({ assets: 10, passed: 3, failed: 3, reach: 1 });
    expect(untestedAssets(counts)).toBe(4);
    expect(measuredCoverage(counts, 'L2')).toBeCloseTo(0.58, 12);
  });

  it('counts a passing asset at the reach of its test, plus the rest of it at the declared coverage', () => {
    expect(measuredCoverage(countMeasuredAssets(['passed'], 0.8), 'L2')).toBeCloseTo(0.8 + 0.2 * 0.7, 12);
    expect(measuredCoverage(countMeasuredAssets(['passed'], 0.8), 'L0')).toBeCloseTo(0.8, 12);
    expect(measuredCoverage(countMeasuredAssets(['passed'], 0.8), 'L3')).toBe(1);
  });

  it('counts the rest of a passing asset at most at the cap of its control', () => {
    expect(measuredCoverage(countMeasuredAssets(['passed'], 0.8), 'L3', 0.4)).toBeCloseTo(0.8 + 0.2 * 0.4, 12);
  });

  it('counts a failing asset as not protected whatever is declared', () => {
    expect(measuredCoverage(countMeasuredAssets(['failed'], 0.8), 'L3')).toBe(0);
  });

  it('counts an untested asset at the declared coverage', () => {
    expect(measuredCoverage(countMeasuredAssets([null, null], 0.8), 'L1')).toBeCloseTo(0.4, 12);
  });

  it('reads the declared coverage when no test reached an asset', () => {
    expect(measuredCoverage(countMeasuredAssets([null, null, null], 0.8), 'L2')).toBeCloseTo(0.7, 12);
  });

  it('counts an untested asset with nothing declared as not protected', () => {
    expect(measuredCoverage(countMeasuredAssets([null, 'passed'], 1), 'L0')).toBe(0.5);
  });

  it('reads a scenario with no asset to protect as absent', () => {
    expect(measuredCoverage(countMeasuredAssets([], 0.8), 'L3')).toBe(0);
  });
});

describe('measuredCoverageOfWorld', () => {
  const counts = countMeasuredAssets(['passed', 'passed', 'failed', null, null], 0.8);

  it('proves the reach of each pass and protects what the world draws of the rest', () => {
    expect(measuredCoverageOfWorld(counts, 0, 0)).toBeCloseTo(1.6 / 5, 12);
    expect(measuredCoverageOfWorld(counts, 2, 2)).toBeCloseTo(4 / 5, 12);
    expect(measuredCoverageOfWorld(counts, 1, 1)).toBeCloseTo((1.6 + 0.2 + 1) / 5, 12);
  });

  it('is the mean coverage when the world draws the declared share of each', () => {
    expect(measuredCoverageOfWorld(counts, 2 * 0.7, 2 * 0.7)).toBeCloseTo(measuredCoverage(counts, 'L2'), 12);
  });
});

describe('measuredCoverageRange', () => {
  it('reads 4 passes at 80% and 3 failures, at 70% declared, from 51% to 57% around a 54% mean', () => {
    const counts = countMeasuredAssets(['passed', 'passed', 'passed', 'passed', 'failed', 'failed', 'failed'], 0.8);

    const range = measuredCoverageRange(counts, 'L2');

    expect(measuredCoverage(counts, 'L2')).toBeCloseTo(3.76 / 7, 12);
    expect(range.p10).toBeCloseTo(3.6 / 7, 12);
    expect(range.p90).toBeCloseTo(4 / 7, 12);
  });

  it('widens when fewer assets are tested', () => {
    const fewTested = measuredCoverageRange(countMeasuredAssets(['passed', null, null, null, null, null], 0.8), 'L2');
    const allTested = measuredCoverageRange(countMeasuredAssets(['passed', 'passed', 'passed', 'passed', 'passed', 'failed'], 0.8), 'L2');

    expect(fewTested.p90 - fewTested.p10).toBeGreaterThan(allTested.p90 - allTested.p10);
  });

  it('is the mean at both ends when no test reached an asset, which nothing draws', () => {
    const counts = countMeasuredAssets([null, null, null], 0.8);

    expect(measuredCoverageRange(counts, 'L2')).toEqual({ p10: measuredCoverage(counts, 'L2'), p90: measuredCoverage(counts, 'L2') });
  });

  it('draws nothing at a declared share of none or of all', () => {
    const counts = countMeasuredAssets(['passed', 'failed', null], 0.8);

    const none = measuredCoverageRange(counts, 'L0');
    const all = measuredCoverageRange(counts, 'L3');

    expect(none.p10).toBeCloseTo(0.8 / 3, 12);
    expect(none.p90).toBeCloseTo(0.8 / 3, 12);
    expect(all.p10).toBeCloseTo(2 / 3, 12);
    expect(all.p90).toBeCloseTo(2 / 3, 12);
  });
});

describe('measuredStrengthRung', () => {
  it('lifts a control declared absent to the first rung once one asset passes', () => {
    expect(measuredStrengthRung(countMeasuredAssets(['passed', 'failed'], 0.8), 'L0')).toBe('L1');
  });

  it('keeps the declared rung otherwise', () => {
    expect(measuredStrengthRung(countMeasuredAssets(['failed'], 0.8), 'L0')).toBe('L0');
    expect(measuredStrengthRung(countMeasuredAssets(['passed'], 0.8), 'L3')).toBe('L3');
  });
});

describe('withFailingFixed', () => {
  it('passes the failing assets it fixes at the same reach and leaves the untested ones untested', () => {
    const fixed = withFailingFixed(countMeasuredAssets(['passed', 'failed', 'failed', null], 0.8), 2);
    expect(fixed).toEqual({ assets: 4, passed: 3, failed: 0, reach: 0.8 });
    expect(untestedAssets(fixed)).toBe(1);
  });
});

describe('countMeasuredCarriers', () => {
  it('sets a third party\'s failing endpoints apart from the tenant\'s own failing assets', () => {
    const counts = countMeasuredCarriers([
      { verdict: 'failed', thirdPartyIds: [] },
      { verdict: 'failed', thirdPartyIds: ['third-party-b', 'third-party-a'] },
      { verdict: 'failed', thirdPartyIds: ['third-party-b'] },
      { verdict: 'passed', thirdPartyIds: ['third-party-a'] },
      { verdict: null, thirdPartyIds: ['third-party-c'] },
    ], 0.8);
    expect(counts).toEqual({
      assets: 5,
      passed: 1,
      failed: 3,
      reach: 0.8,
      failedEndpoints: 2,
      failedByThirdParty: [{ thirdPartyId: 'third-party-a', failed: 1 }, { thirdPartyId: 'third-party-b', failed: 2 }],
    });
    expect(ownFailingAssets(counts)).toBe(1);
  });

  it('counts like the verdicts alone when no failing asset is a third party\'s', () => {
    expect(countMeasuredCarriers([{ verdict: 'failed', thirdPartyIds: [] }, { verdict: 'passed', thirdPartyIds: ['third-party-a'] }], 0.8))
      .toEqual(countMeasuredAssets(['failed', 'passed'], 0.8));
  });

});

describe('countedCarriers', () => {
  it('reads an expired verdict as untested, so an expired failure fails nothing', () => {
    expect(countedCarriers([
      { supportingAssetId: 'one', verdict: 'failed', expired: true, thirdPartyIds: [] },
      { supportingAssetId: 'two', verdict: 'passed', expired: false, thirdPartyIds: [] },
      { supportingAssetId: 'three', verdict: null, expired: false, thirdPartyIds: [] },
    ]).map((carrier) => carrier.verdict)).toEqual([null, 'passed', null]);
  });
});

describe('measuredCheckOf', () => {
  it('measures the post-quantum control with the tls-pqc check, and no other control', () => {
    expect(measuredCheckOf('DIT-PQC')).toBe('tls-pqc');
    expect(measuredCheckOf('DIT')).toBeNull();
    expect(measuredCheckOf('EDR')).toBeNull();
  });

  it('gives the default tls-pqc rule a reach of 0.8', () => {
    expect(TLS_PQC_REACH).toBe(0.8);
  });

  it('keeps a test from raising the declaration of every other control', () => {
    expect(testedEfficacy(0.4, { rate: 1, hostsTested: 10, scopeHosts: 10 })).toBe(0.4);
  });
});
