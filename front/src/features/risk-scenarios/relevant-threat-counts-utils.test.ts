import { describe, expect, it } from 'vitest';
import { STRONG_RELEVANCE_THRESHOLD } from '../threats/components/relevance-proof-utils';
import { countRelevantThreats } from './relevant-threat-counts-utils';

describe('countRelevantThreats', () => {
  it('should count every threat as retained and those at the strong threshold as strong', () => {
    const atThreshold = STRONG_RELEVANCE_THRESHOLD / 100;
    expect(countRelevantThreats([
      { combinedRelevance: atThreshold },
      { combinedRelevance: atThreshold - 0.01 },
      { combinedRelevance: 1 },
      { combinedRelevance: 0.05 },
    ])).toEqual({ retained: 4, strong: 2 });
  });

  it('should count nothing for no threat', () => {
    expect(countRelevantThreats([])).toEqual({ retained: 0, strong: 0 });
  });
});
