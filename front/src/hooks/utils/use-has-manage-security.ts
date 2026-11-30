import { useQuery } from '@tanstack/react-query';
import { useTRPC } from '../../lib';

export const useHasManageSecurity = () => {
  const trpc = useTRPC();
  const { data: hasManageSecurity } = useQuery(trpc.capabilities.hasManageSecurity.queryOptions());
  return hasManageSecurity ?? false;
};
