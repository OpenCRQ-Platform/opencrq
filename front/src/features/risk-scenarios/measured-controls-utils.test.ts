import { describe, expect, it } from 'vitest';
import { carrierMisconfigurationCounts, commonLeverOf, coveragePercent, leverOfShare, retentionReading, riskLeft } from './measured-controls-utils';

describe('carrierMisconfigurationCounts', () => {
  it('should count the misconfigurations and the third parties to ask of a harvest scenario', () => {
    expect(carrierMisconfigurationCounts({ findings: [{}, {}], thirdParties: [{}] })).toEqual({ misconfigurations: 2, thirdParties: 1 });
    expect(carrierMisconfigurationCounts({ findings: [], thirdParties: [{}] })).toEqual({ misconfigurations: 0, thirdParties: 1 });
  });

  it('should count nothing for a scenario of another outcome or with nothing to fix', () => {
    expect(carrierMisconfigurationCounts(null)).toBeNull();
    expect(carrierMisconfigurationCounts(undefined)).toBeNull();
    expect(carrierMisconfigurationCounts({ findings: [], thirdParties: [] })).toBeNull();
  });
});

describe('leverOfShare', () => {
  it('should multiply a share back into the lever it divides', () => {
    expect(leverOfShare({ failingAssets: 3, mean: 1_300_000 })).toEqual({ failingAssets: 3, mean: 3_900_000 });
  });
});

describe('commonLeverOf', () => {
  it('should name the lever every share of the list divides', () => {
    const share = { controlName: 'Post-Quantum Cryptography', failingAssets: 3, mean: 3_800_000 / 3 };

    expect(commonLeverOf([share, share, { ...share }])).toEqual({ failingAssets: 3, mean: 3_800_000 });
  });

  it('should name none when two shares divide different levers, or the list is empty', () => {
    const share = { controlName: 'Post-Quantum Cryptography', failingAssets: 3, mean: 1_000 };

    expect(commonLeverOf([share, { ...share, failingAssets: 2 }])).toBeNull();
    expect(commonLeverOf([share, { ...share, controlName: 'Other' }])).toBeNull();
    expect(commonLeverOf([share, { ...share, mean: 2_000 }])).toBeNull();
    expect(commonLeverOf([])).toBeNull();
  });
});

describe('coveragePercent', () => {
  it('reads a share as a whole percent', () => {
    expect(coveragePercent(0.58)).toBe(58);
    expect(coveragePercent(1 / 3)).toBe(33);
    expect(coveragePercent(0)).toBe(0);
  });
});

describe('riskLeft', () => {
  it('reads the ALE a move leaves, never below zero, and nothing without an ALE', () => {
    expect(riskLeft(1000, 300)).toBe(700);
    expect(riskLeft(1000, 1200)).toBe(0);
    expect(riskLeft(null, 300)).toBeNull();
  });
});

describe('retentionReading', () => {
  const whatIf = {
    lifetimeYears: 10,
    aleMean: 1000,
    levels: [
      { lifetimeYears: 1, mean: 900, p10: 800, p90: 950 },
      { lifetimeYears: 5, mean: 400, p10: 300, p90: 500 },
    ],
  };

  it('reads the level of the lifetime typed and the risk it leaves', () => {
    expect(retentionReading(whatIf, 5)).toEqual({ state: 'amount', mean: 400, p10: 300, p90: 500, riskLeft: 600 });
  });

  it('reads a shorter lifetime with no level as saving nothing', () => {
    expect(retentionReading(whatIf, 8)).toEqual({ state: 'amount', mean: 0, p10: 0, p90: 0, riskLeft: 1000 });
  });

  it('refuses a lifetime that is not shorter, or not a whole number of years from one', () => {
    expect(retentionReading(whatIf, 10)).toEqual({ state: 'not-shorter' });
    expect(retentionReading(whatIf, 0)).toEqual({ state: 'invalid' });
    expect(retentionReading(whatIf, 2.5)).toEqual({ state: 'invalid' });
  });

  it('accepts any lifetime of data sensitive forever', () => {
    expect(retentionReading({ ...whatIf, lifetimeYears: null }, 40)).toMatchObject({ state: 'amount', riskLeft: 1000 });
  });

  it('reads nothing computed without an ALE or a level, and nothing typed as empty', () => {
    expect(retentionReading({ ...whatIf, aleMean: null }, 5)).toEqual({ state: 'not-computed' });
    expect(retentionReading({ ...whatIf, levels: [] }, 5)).toEqual({ state: 'not-computed' });
    expect(retentionReading(whatIf, null)).toEqual({ state: 'empty' });
  });
});
