import { and, eq, inArray } from 'drizzle-orm';
import type { GraphArrangementSurface } from './constants';
import { defineRepository } from '../../registry';
import { graphNodePositions } from './schema';

export interface GraphNodePosition {
  nodeId: string,
  x: number,
  y: number,
}

export const graphArrangementsRepository = defineRepository({
  findNodePositions: async ({ db, views }, surface: GraphArrangementSurface, subjectId: string) =>
    db.select({ id: views.graphNodePositions.id, nodeId: views.graphNodePositions.nodeId, x: views.graphNodePositions.x, y: views.graphNodePositions.y })
      .from(views.graphNodePositions)
      .where(and(eq(views.graphNodePositions.surface, surface), eq(views.graphNodePositions.subjectId, subjectId))),

  insertNodePositions: async ({ db }, rows: Array<typeof graphNodePositions.$inferInsert>) =>
    db.insert(graphNodePositions).values(rows),

  deleteNodePositions: async ({ db }, ids: Array<string>) =>
    db.delete(graphNodePositions).where(inArray(graphNodePositions.id, ids)),

  deleteArrangement: async ({ db }, surface: GraphArrangementSurface, subjectId: string) =>
    db.delete(graphNodePositions).where(and(eq(graphNodePositions.surface, surface), eq(graphNodePositions.subjectId, subjectId))),
});
