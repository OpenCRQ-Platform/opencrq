import {
  GRAPH_ARRANGEMENT_SURFACES,
  MAX_GRAPH_ARRANGEMENT_POSITIONS,
  MAX_GRAPH_COORDINATE,
  MAX_GRAPH_NODE_ID_LENGTH,
} from '@app/module';
import { z } from 'zod';
import type { TenantProcedure } from '../app-router-router';
import { router } from '../../../trpc';

const GRAPH_INPUT = {
  surface: z.enum(GRAPH_ARRANGEMENT_SURFACES),
  subjectId: z.uuid(),
};

const POSITION = z.object({
  nodeId: z.string().min(1).max(MAX_GRAPH_NODE_ID_LENGTH),
  x: z.number().int().min(-MAX_GRAPH_COORDINATE).max(MAX_GRAPH_COORDINATE),
  y: z.number().int().min(-MAX_GRAPH_COORDINATE).max(MAX_GRAPH_COORDINATE),
});

export const graphArrangementsRouter = (procedure: TenantProcedure) => router({
  // bounded-by: a save replaces the graph's positions and takes at most MAX_GRAPH_ARRANGEMENT_POSITIONS
  getGraphArrangement: procedure
    .input(z.object(GRAPH_INPUT))
    .output(z.array(POSITION))
    .query(({ input, ctx: { services, origin } }) =>
      services.withOrigin(origin).graphArrangements.getGraphArrangement(input.surface, input.subjectId)),

  /** Every member of the tenant may rearrange a graph they can open, as every member may link its assets. */
  saveGraphArrangement: procedure
    .input(z.object({ ...GRAPH_INPUT, positions: z.array(POSITION).max(MAX_GRAPH_ARRANGEMENT_POSITIONS) }))
    .output(z.void())
    .mutation(async ({ input, ctx: { services, origin } }) => {
      await services.withOrigin(origin).graphArrangements.saveGraphArrangement(input.surface, input.subjectId, input.positions);
    }),

  resetGraphArrangement: procedure
    .input(z.object(GRAPH_INPUT))
    .output(z.void())
    .mutation(async ({ input, ctx: { services, origin } }) => {
      await services.withOrigin(origin).graphArrangements.resetGraphArrangement(input.surface, input.subjectId);
    }),
});
