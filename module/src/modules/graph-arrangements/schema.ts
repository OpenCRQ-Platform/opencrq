import { integer, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import type { GraphArrangementSurface } from './constants';
import { defineSecurityPolicies, tenantIsolationPolicy } from '../../security';
import { tenants } from '../tenants';

/**
 * Where a reader pinned a node of a graph, shared by every member of the tenant. The subject is a
 * scope, an asset or a requirement depending on the surface, so it carries no foreign key: a row
 * left by a deleted subject is never read again.
 */
export const graphNodePositions = pgTable('graph_node_positions', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  surface: text('surface').$type<GraphArrangementSurface>().notNull(),
  subjectId: uuid('subject_id').notNull(),
  /** An id of the drawing, which may name a group or a ring as well as an asset. */
  nodeId: text('node_id').notNull(),
  x: integer('x').notNull(),
  y: integer('y').notNull(),
}, (table) => [
  unique('graph_node_positions_node_uq').on(table.tenantId, table.surface, table.subjectId, table.nodeId),
]);

defineSecurityPolicies(graphNodePositions, tenantIsolationPolicy);
