import type { IntegrationSource } from './constants';
import { foreignKey, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { defineSecurityPolicies, tenantIsolationPolicy } from '../../security';
import { serviceAccounts } from '../service-accounts/schema';
import { tenants } from '../tenants';

export { INTEGRATION_SOURCES, isIntegrationSource } from './constants';
export type { IntegrationSource } from './constants';

export const integrationSettings = pgTable('integration_settings', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  source: text('source').notNull().$type<IntegrationSource>(),
  serviceAccountId: uuid('service_account_id'),
  lastReportedAt: timestamp('last_reported_at', { withTimezone: true, mode: 'date' }),
  /**
   * When an administrator last asked for a full inventory outside its cadence, until a run that read
   * the whole inventory after the ask clears it. Only the OpenAEV connector reads it today.
   */
  inventoryRequestedAt: timestamp('inventory_requested_at', { withTimezone: true, mode: 'date' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex('integration_settings_tenantid_source_idx').on(table.tenantId, table.source),
  unique('integration_settings_id_tenant_id_uq').on(table.id, table.tenantId),
  foreignKey({
    name: 'integration_settings_service_account_fk',
    columns: [table.serviceAccountId, table.tenantId],
    foreignColumns: [serviceAccounts.id, serviceAccounts.tenantId],
  }).onDelete('set null'),
]);

defineSecurityPolicies(integrationSettings, tenantIsolationPolicy);
