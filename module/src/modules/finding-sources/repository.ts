import type { AnyColumn } from 'drizzle-orm';
import type { FindingSourcePushIdentity } from '../supporting-assets/constants';
import type { UnappliedObservationOutcome } from './constants';
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm';
import { defineRepository } from '../../registry';
import { findingSourceRegistrations } from '../supporting-assets/schema';
import { findingSourceCalls, findingSourceUnappliedMessages } from './schema';

/** The registrations no connector and no push identity holds: the outside sources a person registered. */
const isOutsideSource = (table: { connectorId: AnyColumn, pushIdentity: AnyColumn }) => and(isNull(table.connectorId), isNull(table.pushIdentity));

const timestampOf = (value: string | null): Date | null => (value === null ? null : new Date(value));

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
      .select({
        id: views.findingSourceRegistrations.id,
        sourceType: views.findingSourceRegistrations.source,
        serviceAccountId: views.findingSourceRegistrations.serviceAccountId,
      })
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
  /**
   * Locks an outside source's row for the caller's transaction, so two token changes of one source
   * run one after the other: without it both revoke before either issues, and both new tokens live.
   */
  lockOutsideSource: async ({ db, views }, id: string) => {
    const [row] = await db
      .select({
        id: views.findingSourceRegistrations.id,
        sourceType: views.findingSourceRegistrations.source,
        serviceAccountId: views.findingSourceRegistrations.serviceAccountId,
      })
      .from(views.findingSourceRegistrations)
      .where(and(eq(views.findingSourceRegistrations.id, id), isOutsideSource(views.findingSourceRegistrations)))
      .for('update');
    return row;
  },
  deleteOutsideSource: ({ db }, id: string) =>
    db.delete(findingSourceRegistrations).where(and(eq(findingSourceRegistrations.id, id), isOutsideSource(findingSourceRegistrations))),
  updateOutsideSourceClosings: ({ db }, id: string, closesItself: boolean) => db.update(findingSourceRegistrations)
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- Drizzle: sql template literal must be cast to Date for timestamp columns
    .set({ closesItself, updatedAt: sql`now()` as unknown as Date })
    .where(and(eq(findingSourceRegistrations.id, id), isOutsideSource(findingSourceRegistrations), ne(findingSourceRegistrations.closesItself, closesItself))),

  findPushRegistrationId: async ({ db, views }, pushIdentity: FindingSourcePushIdentity): Promise<string | undefined> => {
    const [row] = await db
      .select({ id: views.findingSourceRegistrations.id })
      .from(views.findingSourceRegistrations)
      .where(eq(views.findingSourceRegistrations.pushIdentity, pushIdentity));
    return row?.id;
  },
  // bounded-by: the tenant's pushed sources, XTM One and the outside sources a security manager registers by hand
  findPushedSources: ({ db, views }) => db
    .select({
      id: views.findingSourceRegistrations.id,
      sourceType: views.findingSourceRegistrations.source,
      pushIdentity: views.findingSourceRegistrations.pushIdentity,
      closesItself: views.findingSourceRegistrations.closesItself,
      serviceAccountId: views.findingSourceRegistrations.serviceAccountId,
      description: views.serviceAccounts.description,
      createdAt: views.findingSourceRegistrations.createdAt,
    })
    .from(views.findingSourceRegistrations)
    .leftJoin(views.serviceAccounts, eq(views.serviceAccounts.id, views.findingSourceRegistrations.serviceAccountId))
    .where(isNull(views.findingSourceRegistrations.connectorId))
    .orderBy(asc(views.findingSourceRegistrations.source)),
  countPushedSources: async ({ db, views }): Promise<number> => {
    const [row] = await db.select({ total: count() }).from(views.findingSourceRegistrations).where(isNull(views.findingSourceRegistrations.connectorId));
    return row?.total ?? 0;
  },

  insertCall: ({ db }, row: typeof findingSourceCalls.$inferInsert) => db.insert(findingSourceCalls).values([row]),
  insertUnappliedMessages: ({ db }, rows: Array<typeof findingSourceUnappliedMessages.$inferInsert>) =>
    db.insert(findingSourceUnappliedMessages).values(rows),
  purgeUnappliedMessagesBefore: async ({ db, views }, before: Date, limit: number): Promise<number> => {
    const ids = (await db.select({ id: views.findingSourceUnappliedMessages.id })
      .from(views.findingSourceUnappliedMessages)
      .where(lt(views.findingSourceUnappliedMessages.receivedAt, before))
      .limit(limit)).map((row) => row.id);
    if (ids.length > 0) {
      await db.delete(findingSourceUnappliedMessages).where(inArray(findingSourceUnappliedMessages.id, ids));
    }
    return ids.length;
  },
  purgeCallsBefore: async ({ db, views }, before: Date, limit: number): Promise<number> => {
    const ids = (await db.select({ id: views.findingSourceCalls.id })
      .from(views.findingSourceCalls)
      .where(lt(views.findingSourceCalls.receivedAt, before))
      .limit(limit)).map((row) => row.id);
    if (ids.length > 0) {
      await db.delete(findingSourceCalls).where(inArray(findingSourceCalls.id, ids));
    }
    return ids.length;
  },
  /** Whether a call over the window had more messages not applied than it keeps. */
  hasCutCall: async ({ db, views }, registrationId: string, since: Date, kept: number): Promise<boolean> => {
    const calls = views.findingSourceCalls;
    const [row] = await db
      .select({ id: calls.id })
      .from(calls)
      .where(and(eq(calls.registrationId, registrationId), gte(calls.receivedAt, since), sql`${calls.assetUnknown} + ${calls.refused} > ${kept}`))
      .limit(1);
    return row !== undefined;
  },

  // bounded-by: one row per pushed source, grouped
  findCallSummaries: ({ db, views }, registrationIds: Array<string>, since: Date) => {
    const calls = views.findingSourceCalls;
    const messageCount = sql`${calls.accepted} + ${calls.ignored} + ${calls.assetUnknown} + ${calls.refused}`;
    return db
      .select({
        registrationId: calls.registrationId,
        accepted: sql<number>`coalesce(sum(${calls.accepted}), 0)`.mapWith(Number),
        assetUnknown: sql<number>`coalesce(sum(${calls.assetUnknown}), 0)`.mapWith(Number),
        refused: sql<number>`coalesce(sum(${calls.refused}), 0)`.mapWith(Number),
        refusedCalls: sql<number>`count(*) filter (where ${calls.callRefusal} is not null)`.mapWith(Number),
        lastMessageAt: sql<Date | null>`max(${calls.receivedAt}) filter (where ${messageCount} > 0)`.mapWith(timestampOf),
        lastCallRefusedWhole: sql<boolean>`(array_agg(${calls.callRefusal} is not null order by ${calls.receivedAt} desc))[1]`,
        lastCallEveryMessageRefused: sql<boolean>`(array_agg(${calls.refused} > 0 and ${calls.refused} = ${messageCount} order by ${calls.receivedAt} desc))[1]`,
      })
      .from(calls)
      .where(and(inArray(calls.registrationId, registrationIds), gte(calls.receivedAt, since)))
      .groupBy(calls.registrationId);
  },
  /**
   * Every observation a pushed source holds, open or not, and its last report: what a source says
   * once its calls are past the retention. A person's observation is never one of them.
   */
  // bounded-by: one row per pushed source, grouped
  findObservationSummaries: ({ db, views }, sources: Array<string>) => {
    const observations = views.assetEvidenceSources;
    return db
      .select({
        source: observations.source,
        total: count(),
        open: sql<number>`count(*) filter (where ${observations.status} = 'open')`.mapWith(Number),
        lastReportedAt: sql<Date | null>`max(${observations.lastReportedAt})`.mapWith(timestampOf),
      })
      .from(observations)
      .where(and(isNull(observations.connectorId), ne(observations.origin, 'manual'), inArray(observations.source, sources)))
      .groupBy(observations.source);
  },
  findUnappliedMessages: ({ db, views }, registrationId: string, since: Date, outcome: UnappliedObservationOutcome | null, limit: number) => {
    const messages = views.findingSourceUnappliedMessages;
    return db
      .select({ id: messages.id, receivedAt: messages.receivedAt, messageId: messages.messageId, outcome: messages.outcome, reason: messages.reason, sourceAssetId: messages.sourceAssetId, hints: messages.hints })
      .from(messages)
      .where(and(eq(messages.registrationId, registrationId), gte(messages.receivedAt, since), outcome === null ? undefined : eq(messages.outcome, outcome)))
      .orderBy(desc(messages.receivedAt), desc(messages.id))
      .limit(limit);
  },
  findRefusedCalls: ({ db, views }, registrationId: string, since: Date, limit: number) => {
    const calls = views.findingSourceCalls;
    return db
      .select({ id: calls.id, receivedAt: calls.receivedAt, callRefusal: calls.callRefusal })
      .from(calls)
      .where(and(eq(calls.registrationId, registrationId), gte(calls.receivedAt, since), isNotNull(calls.callRefusal)))
      .orderBy(desc(calls.receivedAt), desc(calls.id))
      .limit(limit);
  },
});
