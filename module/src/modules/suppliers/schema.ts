import { sql } from 'drizzle-orm';
import { foreignKey, index, pgTable, primaryKey, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { defineSecurityPolicies, tenantIsolationPolicy } from '../../security';
import { supportingAssets } from '../supporting-assets/schema';
import { tenants } from '../tenants';

/**
 * `openctiOrganizationStixId` is a STIX id, not a key to the mirror's row: the mirror can lose the
 * organization and a later stream event bring it back.
 */
export const suppliers = pgTable('suppliers', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  nameFolded: text('name_folded').generatedAlwaysAs(sql`fold_text(name)`),
  description: text('description'),
  openctiOrganizationStixId: text('opencti_organization_stix_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique('suppliers_id_tenant_id_uq').on(table.id, table.tenantId),
  index('suppliers_tenant_name_idx').on(table.tenantId, table.nameFolded, sql`${table.name} collate "C"`, table.id),
]);

defineSecurityPolicies(suppliers, tenantIsolationPolicy);

/** A supplier's endpoint is a supporting asset that OpenAEV reports, which the service checks and the database does not. */
export const supplierEndpoints = pgTable('supplier_endpoints', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  supplierId: uuid('supplier_id').notNull(),
  supportingAssetId: uuid('supporting_asset_id').notNull(),
}, (table) => [
  primaryKey({ name: 'supplier_endpoints_pk', columns: [table.tenantId, table.supplierId, table.supportingAssetId] }),
  foreignKey({
    name: 'supplier_endpoints_supplier_fk',
    columns: [table.supplierId, table.tenantId],
    foreignColumns: [suppliers.id, suppliers.tenantId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'supplier_endpoints_supporting_asset_fk',
    columns: [table.supportingAssetId, table.tenantId],
    foreignColumns: [supportingAssets.id, supportingAssets.tenantId],
  }).onDelete('cascade'),
  index('supplier_endpoints_supporting_asset_idx').on(table.supportingAssetId, table.tenantId),
]);

defineSecurityPolicies(supplierEndpoints, tenantIsolationPolicy);
