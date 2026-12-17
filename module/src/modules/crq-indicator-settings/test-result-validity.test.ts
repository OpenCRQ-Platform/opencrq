import { describe, expect, it } from 'vitest';
import type { FindingListState } from '../supporting-assets/constants';
import { staleTest } from './test-result-validity';

const NOW = new Date('2026-12-13T12:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000);

const expectation = (lastTested: number | null, listState: FindingListState = 'applicable', firstSeen = 200) => ({
  type: 'attack_simulation' as const, listState, lastEvaluatedAt: lastTested === null ? null : daysAgo(lastTested), firstSeenAt: daysAgo(firstSeen),
});

describe('staleTest', () => {
  it('should read an expectation tested more than 35 days ago as stale while no validity is set, still counting', () => {
    expect(staleTest(expectation(94), { measuredValidityDays: null }, NOW)).toEqual({ since: daysAgo(94), days: 94, afterDays: 35, counts: true });
    expect(staleTest(expectation(35), { measuredValidityDays: null }, NOW)).toBeNull();
  });

  it('should read the tenant\'s validity as the bound, past which the result no longer counts', () => {
    expect(staleTest(expectation(20), { measuredValidityDays: 14 }, NOW)).toEqual({ since: daysAgo(20), days: 20, afterDays: 14, counts: false });
    expect(staleTest(expectation(40), { measuredValidityDays: 60 }, NOW)).toBeNull();
  });

  it('should age a passed expectation, and never a resolved or set aside one, which the engine does not count', () => {
    expect(staleTest(expectation(94, 'passed'), { measuredValidityDays: null }, NOW)).toMatchObject({ days: 94 });
    expect(staleTest(expectation(94, 'resolved'), { measuredValidityDays: null }, NOW)).toBeNull();
    expect(staleTest(expectation(94, 'set_aside'), { measuredValidityDays: 30 }, NOW)).toBeNull();
  });

  it('should age an expectation never tested from its first sighting', () => {
    expect(staleTest(expectation(null, 'applicable', 100), { measuredValidityDays: 30 }, NOW)).toEqual({ since: daysAgo(100), days: 100, afterDays: 30, counts: false });
    expect(staleTest(expectation(null, 'applicable', 10), { measuredValidityDays: 30 }, NOW)).toBeNull();
  });

  it('should never age a defect', () => {
    expect(staleTest({ ...expectation(200), type: 'vulnerability' }, { measuredValidityDays: 14 }, NOW)).toBeNull();
    expect(staleTest({ ...expectation(200), type: 'misconfiguration' }, { measuredValidityDays: null }, NOW)).toBeNull();
  });
});
