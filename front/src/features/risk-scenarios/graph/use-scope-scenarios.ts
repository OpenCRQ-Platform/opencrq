import { useQuery } from '@tanstack/react-query';
import { useTRPC } from '../../../lib';

/** The risk scenarios of a scope as the graphs draw them; read only once `enabled`. */
export const useScopeScenarios = (organizationId: string, enabled: boolean) => {
  const trpc = useTRPC();
  return useQuery(trpc.requirements.getScenarioGraphInScope.queryOptions({ organizationId }, { enabled }));
};
