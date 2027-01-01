import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { SyncFindingType } from './constants';
import { defineSecurityPolicies, tenantIsolationPolicy } from '../../security';
import { manageSecurityWritePolicy } from '../../security/policies';
import { integrationSettings } from '../integration-settings/schema';
import { serviceAccounts } from '../service-accounts/schema';
import { tenants } from '../tenants';
import { users } from '../users/schema';

/** What a connector synchronizes of one type of finding. A type with no row is synchronized whole. */
export const connectorSyncRules = pgTable('connector_sync_rules', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id').notNull(),
  findingType: text('finding_type').notNull().$type<SyncFindingType>(),
  enabled: boolean('enabled').notNull(),
  /** The only scanners whose findings are synchronized; null for every scanner. */
  scanners: text('scanners').array(),
  changedAt: timestamp('changed_at', { withTimezone: true, mode: 'date' }).notNull(),
}, (table) => [
  primaryKey({ name: 'connector_sync_rules_pk', columns: [table.connectorId, table.findingType] }),
  foreignKey({
    name: 'connector_sync_rules_connector_fk',
    columns: [table.connectorId, table.tenantId],
    foreignColumns: [integrationSettings.id, integrationSettings.tenantId],
  }).onDelete('cascade'),
]);

defineSecurityPolicies(connectorSyncRules, tenantIsolationPolicy, manageSecurityWritePolicy);

/** One rule changed by one save, before and after. */
export const connectorSyncRuleEvents = pgTable('connector_sync_rule_events', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id').notNull(),
  findingType: text('finding_type').notNull().$type<SyncFindingType>(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  serviceAccountId: uuid('service_account_id'),
  oldEnabled: boolean('old_enabled').notNull(),
  oldScanners: text('old_scanners').array(),
  newEnabled: boolean('new_enabled').notNull(),
  newScanners: text('new_scanners').array(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull(),
}, (table) => [
  foreignKey({
    name: 'connector_sync_rule_events_connector_fk',
    columns: [table.connectorId, table.tenantId],
    foreignColumns: [integrationSettings.id, integrationSettings.tenantId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'connector_sync_rule_events_service_account_fk',
    columns: [table.serviceAccountId, table.tenantId],
    foreignColumns: [serviceAccounts.id, serviceAccounts.tenantId],
  }).onDelete('set null'),
  check('connector_sync_rule_events_one_actor_ck', sql`NOT (${table.userId} IS NOT NULL AND ${table.serviceAccountId} IS NOT NULL)`),
  index('connector_sync_rule_events_connector_date_idx').on(table.connectorId, table.createdAt.desc().nullsFirst(), table.id.desc().nullsFirst()),
]);

defineSecurityPolicies(connectorSyncRuleEvents, tenantIsolationPolicy, manageSecurityWritePolicy);

/** The scanners a connector's source has named on a type of finding: what a rule can choose from. Written by the sync. */
export const connectorSyncScanners = pgTable('connector_sync_scanners', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id').notNull(),
  findingType: text('finding_type').notNull().$type<SyncFindingType>(),
  scanner: text('scanner').notNull(),
}, (table) => [
  primaryKey({ name: 'connector_sync_scanners_pk', columns: [table.connectorId, table.findingType, table.scanner] }),
  foreignKey({
    name: 'connector_sync_scanners_connector_fk',
    columns: [table.connectorId, table.tenantId],
    foreignColumns: [integrationSettings.id, integrationSettings.tenantId],
  }).onDelete('cascade'),
]);

defineSecurityPolicies(connectorSyncScanners, tenantIsolationPolicy);
