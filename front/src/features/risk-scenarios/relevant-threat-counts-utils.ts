import { resolveRelevanceBand, toRelevancePercent } from '../threats/components/relevance-proof-utils';

export interface RelevantThreatCounts {
  retained: number,
  /** Those in the band the Threat tab draws as strong. */
  strong: number,
}

export const countRelevantThreats = (items: ReadonlyArray<{ combinedRelevance: number }>): RelevantThreatCounts => ({
  retained: items.length,
  strong: items.filter((item) => resolveRelevanceBand(toRelevancePercent(item.combinedRelevance)) === 'strong').length,
});
