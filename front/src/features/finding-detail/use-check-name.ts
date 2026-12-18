import { skipToken, useQuery } from '@tanstack/react-query';
import type { CheckRef } from './check-ref';
import { useTRPC } from '../../lib';
import { isCheckNameRef } from './check-ref';
import { misconfigurationLabel } from './misconfiguration-vocabulary';

/** A compliance check is named by its definition, which only the server reads: its folded name stands in until then. */
export const useCheckName = (checkRef: CheckRef): string => {
  const trpc = useTRPC();
  const { data } = useQuery(trpc.findingScore.getUniqueMisconfigurationFinding.queryOptions(
    isCheckNameRef(checkRef) ? { checkName: checkRef.checkName } : skipToken,
  ));
  return isCheckNameRef(checkRef) ? (data?.name ?? checkRef.checkName) : misconfigurationLabel(checkRef.kind, checkRef.detail);
};
