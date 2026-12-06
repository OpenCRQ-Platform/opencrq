import { useQuery } from '@tanstack/react-query';
import type { CarrierMisconfigurationCounts } from './measured-controls-utils';
import { useTRPC } from '../../lib';
import { carrierMisconfigurationCounts } from './measured-controls-utils';

/** `carrierMisconfigurationCounts` of a scenario, read from `crqIndicators.getScenarioPriorityMisconfigurations`. */
export const useCarrierMisconfigurationCounts = (riskScenarioId: string): { isLoading: boolean, counts: CarrierMisconfigurationCounts | null } => {
  const trpc = useTRPC();
  const { data, isLoading } = useQuery(trpc.crqIndicators.getScenarioPriorityMisconfigurations.queryOptions({ riskScenarioId }));
  return { isLoading, counts: carrierMisconfigurationCounts(data) };
};
