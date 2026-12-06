import { sql } from 'drizzle-orm';
import { check, foreignKey, index, pgTable, primaryKey, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import type { ThirdPartyRelationship } from './constants';
import { defineSecurityPolicies, tenantIsolationPolicy } from '../../security';
import { supportingAssets } from '../supporting-assets/schema';
import { tenants } from '../tenants';
import { THIRD_PARTY_RELATIONSHIPS } from './constants';

const RELATIONSHIP_LITERALS = sql.raw(THIRD_PARTY_RELATIONSHIPS.map((relationship) => `'${relationship}'`).join(', '));

/**
 * An external organization the tenant depends on or serves. It holds no risk figure and no scope of
 * its own: what it brings is read from the tenant's scenarios, through the assets it operates.
 *
 * `domains` are host names the third party owns, normalized by the service, and two third parties may
 * name the same one.
 *
 * `openctiOrganizationStixId` is a STIX id, not a key to the mirror's row: the mirror can lose the
 * organization and a later stream event bring it back.
 */
export const thirdParties = pgTable('third_parties', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  nameFolded: text('name_folded').generatedAlwaysAs(sql`fold_text(name)`),
  description: text('description'),
  relationship: text('relationship').$type<ThirdPartyRelationship>().notNull(),
  domains: text('domains').array().notNull().default(sql`'{}'::text[]`),
  openctiOrganizationStixId: text('opencti_organization_stix_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique('third_parties_id_tenant_id_uq').on(table.id, table.tenantId),
  index('third_parties_tenant_name_idx').on(table.tenantId, table.nameFolded, sql`${table.name} collate "C"`, table.id),
  check('third_parties_relationship_ck', sql`${table.relationship} IN (${RELATIONSHIP_LITERALS})`),
]);

defineSecurityPolicies(thirdParties, tenantIsolationPolicy);

/**
 * The assets a third party operates: its server receiving the tenant's data, its SaaS tenant, its
 * exposed endpoint. The access it holds into the estate and the software it ships are not rows here.
 * The service accepts only supporting assets OpenAEV reports, which the database does not check.
 */
export const thirdPartyAssets = pgTable('third_party_assets', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  thirdPartyId: uuid('third_party_id').notNull(),
  supportingAssetId: uuid('supporting_asset_id').notNull(),
}, (table) => [
  primaryKey({ name: 'third_party_assets_pk', columns: [table.tenantId, table.thirdPartyId, table.supportingAssetId] }),
  foreignKey({
    name: 'third_party_assets_third_party_fk',
    columns: [table.thirdPartyId, table.tenantId],
    foreignColumns: [thirdParties.id, thirdParties.tenantId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'third_party_assets_supporting_asset_fk',
    columns: [table.supportingAssetId, table.tenantId],
    foreignColumns: [supportingAssets.id, supportingAssets.tenantId],
  }).onDelete('cascade'),
  index('third_party_assets_supporting_asset_idx').on(table.supportingAssetId, table.tenantId),
]);

defineSecurityPolicies(thirdPartyAssets, tenantIsolationPolicy);
