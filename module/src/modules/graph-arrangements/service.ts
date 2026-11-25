import { uuidv7 } from 'uuidv7';
import type { GraphArrangementSurface } from './constants';
import type { GraphNodePosition } from './repository';
import { diffRows } from '../../db/row-diff';
import { defineService } from '../../registry';
import { requireTenantId } from '../../security';
import { graphArrangementsRepository } from './repository';

const positionKey = (position: GraphNodePosition): string => `${position.nodeId}\u0000${position.x}\u0000${position.y}`;

export const graphArrangementsService = defineService(
  'graphArrangements',
  graphArrangementsRepository,
).implement({
  getGraphArrangement: async ({ repo }, surface: GraphArrangementSurface, subjectId: string): Promise<Array<GraphNodePosition>> =>
    (await repo.findNodePositions(surface, subjectId)).map(({ nodeId, x, y }) => ({ nodeId, x, y })),

  /**
   * Replaces the pinned positions of the graph with these, writing only the nodes that moved, so a
   * save that changes nothing rings no doorbell. The last node id given wins over an earlier one.
   */
  saveGraphArrangement: async ({ atomic, eventOrigin }, surface: GraphArrangementSurface, subjectId: string, positions: ReadonlyArray<GraphNodePosition>) => {
    const tenantId = requireTenantId(eventOrigin);
    const wanted = [...new Map(positions.map((position) => [position.nodeId, position])).values()];
    await atomic(async ({ repo }) => {
      const held = await repo.findNodePositions(surface, subjectId);
      const { stale, missing } = diffRows(held, wanted, positionKey, positionKey);
      if (stale.length > 0) {
        await repo.deleteNodePositions(stale.map((row) => row.id));
      }
      if (missing.length > 0) {
        await repo.insertNodePositions(missing.map((position) => ({ id: uuidv7(), tenantId, surface, subjectId, ...position })));
      }
    });
  },

  resetGraphArrangement: async ({ repo }, surface: GraphArrangementSurface, subjectId: string) => {
    await repo.deleteArrangement(surface, subjectId);
  },
});
