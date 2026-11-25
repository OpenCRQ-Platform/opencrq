import type { GraphArrangementSurface } from '@app/module/client';
import type { ColumnGraphArrangement } from '../../components/shared/column-graph';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTRPC } from '../../lib';

/**
 * The arrangement of one graph, shared by the tenant's members. A save or a reset writes the cache
 * before the server answers, so a refetch already on its way cannot put back what the reader moved.
 */
export const useGraphArrangement = (surface: GraphArrangementSurface, subjectId: string): ColumnGraphArrangement => {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const input = { surface, subjectId };
  const query = useQuery(trpc.graphArrangements.getGraphArrangement.queryOptions(input));
  const queryKey = trpc.graphArrangements.getGraphArrangement.queryKey(input);
  const write = async (positions: Array<{ nodeId: string, x: number, y: number }>): Promise<void> => {
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData(queryKey, positions);
  };
  const save = useMutation(trpc.graphArrangements.saveGraphArrangement.mutationOptions({
    meta: { skipSuccessToast: true },
    onMutate: (variables) => write(variables.positions),
  }));
  const reset = useMutation(trpc.graphArrangements.resetGraphArrangement.mutationOptions({
    meta: { skipSuccessToast: true },
    onMutate: () => write([]),
  }));
  return {
    key: `${surface}:${subjectId}`,
    // A graph whose arrangement cannot be read opens as the forces lay it out.
    positions: query.isError ? [] : query.data,
    onSave: (positions) => save.mutate({ surface, subjectId, positions: [...positions] }),
    onReset: () => reset.mutate({ surface, subjectId }),
  };
};
