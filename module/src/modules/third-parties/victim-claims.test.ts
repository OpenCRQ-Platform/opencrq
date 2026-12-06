import { describe, expect, it } from 'vitest';
import { summarizeVictimClaims, victimClaimDate } from './victim-claims';

describe('victimClaimDate', () => {
  it('should read the start of the targeting before the date the claim was written', () => {
    expect(victimClaimDate({ startTime: '2024-03-01T00:00:00Z', created: '2025-01-01T00:00:00Z' })).toEqual(new Date('2024-03-01T00:00:00Z'));
  });

  it('should fall back to the date the claim was written when the start does not parse', () => {
    expect(victimClaimDate({ startTime: 'not a date', created: '2025-01-01T00:00:00Z' })).toEqual(new Date('2025-01-01T00:00:00Z'));
  });

  it('should have no date when neither parses', () => {
    expect(victimClaimDate({ startTime: null, created: null })).toBeNull();
  });
});

describe('summarizeVictimClaims', () => {
  it('should count every claim and bound the dates by the earliest and the latest', () => {
    expect(summarizeVictimClaims([
      { startTime: '2025-06-01T00:00:00Z', created: null },
      { startTime: null, created: '2023-02-01T00:00:00Z' },
      { startTime: null, created: null },
    ])).toEqual({ count: 3, firstAt: new Date('2023-02-01T00:00:00Z'), lastAt: new Date('2025-06-01T00:00:00Z') });
  });

  it('should have no bounds without a claim', () => {
    expect(summarizeVictimClaims([])).toEqual({ count: 0, firstAt: null, lastAt: null });
  });
});
