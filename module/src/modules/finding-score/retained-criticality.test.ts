import { describe, expect, it } from 'vitest';
import { ASSET_CRITICALITY_SEVERITY } from '../supporting-assets/constants';
import { derivedCriticalityOfRank, retainedCriticality, retainedCriticalityOfLevel } from './retained-criticality';

describe('retainedCriticality', () => {
  it('should take a derived level above the declared one', () => {
    expect(retainedCriticality('low', ASSET_CRITICALITY_SEVERITY.very_high)).toEqual({ criticality: 'very_high', source: 'derived' });
  });

  it('should keep the declared criticality when every derived level is below it or equal', () => {
    expect(retainedCriticality('very_high', ASSET_CRITICALITY_SEVERITY.high)).toEqual({ criticality: 'very_high', source: 'declared' });
    expect(retainedCriticality('high', ASSET_CRITICALITY_SEVERITY.high)).toEqual({ criticality: 'high', source: 'declared' });
  });

  it('should score a declared unknown with the derived level, and leave it unknown without one', () => {
    expect(retainedCriticality('unknown', ASSET_CRITICALITY_SEVERITY.high)).toEqual({ criticality: 'high', source: 'derived' });
    expect(retainedCriticality('unknown', null)).toEqual({ criticality: 'unknown', source: 'declared' });
  });

  it('should keep the declared criticality against the rank of links passing only not applicable', () => {
    expect(retainedCriticality('unknown', -1)).toEqual({ criticality: 'unknown', source: 'declared' });
  });
});

describe('retainedCriticalityOfLevel', () => {
  it('should take a derived level above the declared one', () => {
    expect(retainedCriticalityOfLevel('low', 'very_high')).toEqual({ criticality: 'very_high', source: 'derived' });
    expect(retainedCriticalityOfLevel('unknown', 'medium')).toEqual({ criticality: 'medium', source: 'derived' });
  });

  it('should keep the declared criticality on a tie, above the derived level and without one', () => {
    expect(retainedCriticalityOfLevel('high', 'high')).toEqual({ criticality: 'high', source: 'declared' });
    expect(retainedCriticalityOfLevel('very_high', 'low')).toEqual({ criticality: 'very_high', source: 'declared' });
    expect(retainedCriticalityOfLevel('low', null)).toEqual({ criticality: 'low', source: 'declared' });
    expect(retainedCriticalityOfLevel('unknown', null)).toEqual({ criticality: 'unknown', source: 'declared' });
  });

  it('should agree with the rank spelling on every pair', () => {
    for (const declared of ['unknown', 'low', 'medium', 'high', 'very_high'] as const) {
      for (const derived of [null, 'low', 'medium', 'high', 'very_high'] as const) {
        expect(retainedCriticalityOfLevel(declared, derived)).toEqual(retainedCriticality(declared, derived === null ? null : ASSET_CRITICALITY_SEVERITY[derived]));
      }
    }
  });
});

describe('derivedCriticalityOfRank', () => {
  it('should read a rank back as its level, and no rank or a not applicable one as none', () => {
    expect(derivedCriticalityOfRank(ASSET_CRITICALITY_SEVERITY.high)).toBe('high');
    expect(derivedCriticalityOfRank(null)).toBeNull();
    expect(derivedCriticalityOfRank(-1)).toBeNull();
  });
});
