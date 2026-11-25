import { describe, expect, it } from 'vitest';
import { ASSET_CRITICALITY_SEVERITY } from '../supporting-assets/constants';
import { retainedCriticality } from './retained-criticality';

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
});
