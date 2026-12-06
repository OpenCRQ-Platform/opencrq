import { useQuery } from '@tanstack/react-query';
import type { RelevantThreatCounts } from './relevant-threat-counts-utils';
import { useTRPC } from '../../lib';
import { countRelevantThreats } from './relevant-threat-counts-utils';

/**
 * The scenario's relevant threats, counted as the Threat tab lists them. Undefined while loading,
 * null when the query failed.
 */
export const useRelevantThreatCounts = (riskScenarioId: string): RelevantThreatCounts | null | undefined => {
  const trpc = useTRPC();
  const { data, isError } = useQuery(trpc.threats.getRelevantForScenario.queryOptions({ scenarioId: riskScenarioId }));
  if (data === undefined) {
    return isError ? null : undefined;
  }
  return countRelevantThreats(data.items);
};
