import { describe, expect, it } from 'vitest';
import {
  countMeasuredAssets,
  countMeasuredCarriers,
  measuredCheckOf,
  measuredCoverage,
  measuredStrengthRung,
  ownFailingAssets,
  untestedAssets,
  withFailingFixed,
} from './measured-coverage';
import { testedEfficacy } from './tested-efficacy';

describe('measuredCoverage', () => {
  it('reads 10 assets, 6 tested of which 3 pass, at 70 % declared as 58 %', () => {
    const counts = countMeasuredAssets([
      'passed', 'passed', 'passed', 'failed', 'failed', 'failed', null, null, null, null,
    ]);
    expect(counts).toEqual({ assets: 10, passed: 3, failed: 3 });
    expect(untestedAssets(counts)).toBe(4);
    expect(measuredCoverage(counts, 'L2')).toBeCloseTo(0.58, 12);
  });

  it('counts a passing asset as protected whatever is declared', () => {
    expect(measuredCoverage(countMeasuredAssets(['passed']), 'L0')).toBe(1);
  });

  it('counts a failing asset as not protected whatever is declared', () => {
    expect(measuredCoverage(countMeasuredAssets(['failed']), 'L3')).toBe(0);
  });

  it('counts an untested asset at the declared coverage', () => {
    expect(measuredCoverage(countMeasuredAssets([null, null]), 'L1')).toBeCloseTo(0.4, 12);
  });

  it('counts an untested asset with nothing declared as not protected', () => {
    expect(measuredCoverage(countMeasuredAssets([null, 'passed']), 'L0')).toBe(0.5);
  });

  it('reads a scenario with no asset to protect as absent', () => {
    expect(measuredCoverage(countMeasuredAssets([]), 'L3')).toBe(0);
  });
});

describe('measuredStrengthRung', () => {
  it('lifts a control declared absent to the first rung once one asset passes', () => {
    expect(measuredStrengthRung(countMeasuredAssets(['passed', 'failed']), 'L0')).toBe('L1');
  });

  it('keeps the declared rung otherwise', () => {
    expect(measuredStrengthRung(countMeasuredAssets(['failed']), 'L0')).toBe('L0');
    expect(measuredStrengthRung(countMeasuredAssets(['passed']), 'L3')).toBe('L3');
  });
});

describe('withFailingFixed', () => {
  it('passes the failing assets it fixes and leaves the untested ones untested', () => {
    const fixed = withFailingFixed(countMeasuredAssets(['passed', 'failed', 'failed', null]), 2);
    expect(fixed).toEqual({ assets: 4, passed: 3, failed: 0 });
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
    ]);
    expect(counts).toEqual({
      assets: 5,
      passed: 1,
      failed: 3,
      failedEndpoints: 2,
      failedByThirdParty: [{ thirdPartyId: 'third-party-a', failed: 1 }, { thirdPartyId: 'third-party-b', failed: 2 }],
    });
    expect(ownFailingAssets(counts)).toBe(1);
  });

  it('counts like the verdicts alone when no failing asset is a third party\'s', () => {
    expect(countMeasuredCarriers([{ verdict: 'failed', thirdPartyIds: [] }, { verdict: 'passed', thirdPartyIds: ['third-party-a'] }]))
      .toEqual(countMeasuredAssets(['failed', 'passed']));
  });
});

describe('measuredCheckOf', () => {
  it('measures the post-quantum control with the tls-pqc check, and no other control', () => {
    expect(measuredCheckOf('DIT-PQC')).toBe('tls-pqc');
    expect(measuredCheckOf('DIT')).toBeNull();
    expect(measuredCheckOf('EDR')).toBeNull();
  });

  it('keeps a test from raising the declaration of every other control', () => {
    expect(testedEfficacy(0.4, { rate: 1, hostsTested: 10, scopeHosts: 10 })).toBe(0.4);
  });
});
