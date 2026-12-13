import { describe, expect, it } from 'vitest';
import { staleTest } from './test-result-validity';

const NOW = new Date('2026-12-13T12:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000);

describe('staleTest', () => {
  it('should read an expectation tested more than 35 days ago as stale while no validity is set, still counting', () => {
    expect(staleTest({ type: 'expectation', lastEvaluatedAt: daysAgo(94) }, { measuredValidityDays: null }, NOW)).toEqual({ days: 94, afterDays: 35, counts: true });
    expect(staleTest({ type: 'expectation', lastEvaluatedAt: daysAgo(35) }, { measuredValidityDays: null }, NOW)).toBeNull();
  });

  it('should read the tenant\'s validity as the bound, past which the result no longer counts', () => {
    expect(staleTest({ type: 'expectation', lastEvaluatedAt: daysAgo(20) }, { measuredValidityDays: 14 }, NOW)).toEqual({ days: 20, afterDays: 14, counts: false });
    expect(staleTest({ type: 'expectation', lastEvaluatedAt: daysAgo(40) }, { measuredValidityDays: 60 }, NOW)).toBeNull();
  });

  it('should never age a defect, nor an expectation never tested', () => {
    expect(staleTest({ type: 'vulnerability', lastEvaluatedAt: daysAgo(200) }, { measuredValidityDays: 14 }, NOW)).toBeNull();
    expect(staleTest({ type: 'misconfiguration', lastEvaluatedAt: daysAgo(200) }, { measuredValidityDays: null }, NOW)).toBeNull();
    expect(staleTest({ type: 'expectation', lastEvaluatedAt: null }, { measuredValidityDays: 14 }, NOW)).toBeNull();
  });
});
