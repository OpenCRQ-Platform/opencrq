import type { AnyColumn } from 'drizzle-orm';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { defineRepository } from '../../registry';
import { findingSourceRegistrations } from '../supporting-assets/schema';

/** The registrations no connector and no push identity holds: the outside sources a person registered. */
const isOutsideSource = (table: { connectorId: AnyColumn, pushIdentity: AnyColumn }) => and(isNull(table.connectorId), isNull(table.pushIdentity));

export const findingSourcesRepository = defineRepository({
  insertOutsideSource: ({ db }, row: { id: string, tenantId: string, source: string, closesItself: boolean, serviceAccountId: string }) =>
    db.insert(findingSourceRegistrations).values([row]),
  // bounded-by: the tenant's outside sources, which a security manager registers by hand
  findOutsideSources: ({ db, views }) => db
    .select({
      id: views.findingSourceRegistrations.id,
      sourceType: views.findingSourceRegistrations.source,
      closesItself: views.findingSourceRegistrations.closesItself,
      serviceAccountId: views.findingSourceRegistrations.serviceAccountId,
      createdAt: views.findingSourceRegistrations.createdAt,
    })
    .from(views.findingSourceRegistrations)
    .where(isOutsideSource(views.findingSourceRegistrations))
    .orderBy(asc(views.findingSourceRegistrations.source)),
  findOutsideSourceById: async ({ db, views }, id: string) => {
    const [row] = await db
      .select({ id: views.findingSourceRegistrations.id, serviceAccountId: views.findingSourceRegistrations.serviceAccountId })
      .from(views.findingSourceRegistrations)
      .where(and(eq(views.findingSourceRegistrations.id, id), isOutsideSource(views.findingSourceRegistrations)));
    return row;
  },
  findOutsideSourceByAccount: async ({ db, views }, serviceAccountId: string) => {
    const [row] = await db
      .select({
        id: views.findingSourceRegistrations.id,
        sourceType: views.findingSourceRegistrations.source,
        closesItself: views.findingSourceRegistrations.closesItself,
      })
      .from(views.findingSourceRegistrations)
      .where(and(eq(views.findingSourceRegistrations.serviceAccountId, serviceAccountId), isOutsideSource(views.findingSourceRegistrations)));
    return row;
  },
  deleteOutsideSource: ({ db }, id: string) =>
    db.delete(findingSourceRegistrations).where(and(eq(findingSourceRegistrations.id, id), isOutsideSource(findingSourceRegistrations))),
});
