import { asc, desc, eq, sql } from 'drizzle-orm';
import { defineRepository } from '../../registry';
import { connectorSyncRuleEvents, connectorSyncRules, connectorSyncScanners } from './schema';

export const connectorSyncRulesRepository = defineRepository({
  findRules: ({ db, views }, connectorId: string) => db
    .select({
      findingType: views.connectorSyncRules.findingType,
      enabled: views.connectorSyncRules.enabled,
      scanners: views.connectorSyncRules.scanners,
      changedAt: views.connectorSyncRules.changedAt,
    })
    .from(views.connectorSyncRules)
    .where(eq(views.connectorSyncRules.connectorId, connectorId)),

  /**
   * Holds the connector until the transaction ends, so two saves compare, write and journal its rules
   * one after the other. False when the connector is not visible. Holds only inside `atomic`.
   */
  lockConnectorForUpdate: async ({ db, views }, connectorId: string) => (await db
    .select({ id: views.integrationSettings.id })
    .from(views.integrationSettings)
    .where(eq(views.integrationSettings.id, connectorId))
    .for('no key update')).length > 0,

  isConnectorVisible: async ({ db, views }, connectorId: string) => (await db
    .select({ id: views.integrationSettings.id })
    .from(views.integrationSettings)
    .where(eq(views.integrationSettings.id, connectorId))
    .limit(1)).length > 0,

  upsertRule: async ({ db }, values: typeof connectorSyncRules.$inferInsert) => {
    const { enabled, changedAt } = values;
    const scanners = values.scanners ?? null;
    await db.insert(connectorSyncRules).values([values]).onConflictDoUpdate({
      target: [connectorSyncRules.connectorId, connectorSyncRules.findingType],
      set: { enabled, scanners, changedAt },
    });
  },

  insertEvents: async ({ db }, rows: Array<typeof connectorSyncRuleEvents.$inferInsert>) => {
    if (rows.length > 0) {
      await db.insert(connectorSyncRuleEvents).values(rows);
    }
  },

  findEvents: ({ db, views }, connectorId: string, limit: number) => db
    .select({
      id: views.connectorSyncRuleEvents.id,
      findingType: views.connectorSyncRuleEvents.findingType,
      oldEnabled: views.connectorSyncRuleEvents.oldEnabled,
      oldScanners: views.connectorSyncRuleEvents.oldScanners,
      newEnabled: views.connectorSyncRuleEvents.newEnabled,
      newScanners: views.connectorSyncRuleEvents.newScanners,
      createdAt: views.connectorSyncRuleEvents.createdAt,
      userName: sql<string | null>`coalesce(${views.users.name}, ${views.users.email})`,
      serviceAccountId: views.connectorSyncRuleEvents.serviceAccountId,
      serviceAccountName: views.serviceAccounts.name,
    })
    .from(views.connectorSyncRuleEvents)
    .leftJoin(views.users, eq(views.users.id, views.connectorSyncRuleEvents.userId))
    .leftJoin(views.serviceAccounts, eq(views.serviceAccounts.id, views.connectorSyncRuleEvents.serviceAccountId))
    .where(eq(views.connectorSyncRuleEvents.connectorId, connectorId))
    .orderBy(desc(views.connectorSyncRuleEvents.createdAt), desc(views.connectorSyncRuleEvents.id))
    .limit(limit),

  findScanners: ({ db, views }, connectorId: string) => db
    .select({ findingType: views.connectorSyncScanners.findingType, scanner: views.connectorSyncScanners.scanner })
    .from(views.connectorSyncScanners)
    .where(eq(views.connectorSyncScanners.connectorId, connectorId))
    .orderBy(asc(views.connectorSyncScanners.scanner)),

  /** A scanner already known is left alone, so a sync that learns nothing writes nothing. */
  insertScanners: async ({ db }, rows: Array<typeof connectorSyncScanners.$inferInsert>) => {
    if (rows.length > 0) {
      await db.insert(connectorSyncScanners).values(rows).onConflictDoNothing();
    }
  },
});
