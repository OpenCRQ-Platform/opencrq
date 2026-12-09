import { describe, expect, it } from 'vitest';
import { declaredCriticalityOrigin } from './criticality-origin';

const identity = { id: 'identity-1', name: 'Alice', derivedName: null };

describe('declaredCriticalityOrigin', () => {
  it('should say nothing of an unknown criticality', () => {
    expect(declaredCriticalityOrigin('unknown', { manual: null, reports: [], lift: null })).toEqual({ kind: 'unknown' });
  });

  it('should name a value saved by hand before any connector', () => {
    expect(declaredCriticalityOrigin('high', { manual: 'high', reports: [{ source: 'microsoft-graph', reportedCriticality: 'very_high' }], lift: null }))
      .toEqual({ kind: 'manual' });
  });

  it('should name every connector reporting the declared band, once each', () => {
    expect(declaredCriticalityOrigin('high', {
      manual: null,
      reports: [
        { source: 'microsoft-graph', reportedCriticality: 'high' },
        { source: 'microsoft-graph', reportedCriticality: 'high' },
        { source: 'openaev', reportedCriticality: 'low' },
        { source: null, reportedCriticality: 'high' },
      ],
      lift: { criticality: 'high', identity },
    })).toEqual({ kind: 'connector', sources: ['microsoft-graph'] });
  });

  it('should name the identity when its lift gives the band', () => {
    expect(declaredCriticalityOrigin('very_high', { manual: null, reports: [{ source: 'microsoft-graph', reportedCriticality: 'low' }], lift: { criticality: 'very_high', identity } }))
      .toEqual({ kind: 'identity', identity });
  });
});
