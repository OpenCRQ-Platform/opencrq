import { sql } from 'drizzle-orm';
import { check, foreignKey, index, pgTable, primaryKey, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import type { InterestedPartyKind } from './constants';
import { defineSecurityPolicies, tenantIsolationPolicy } from '../../security';
import { organizations } from '../organizations/schema';
import { requirements } from '../requirements/schema';
import { tenants } from '../tenants';
import { INTERESTED_PARTY_KINDS } from './constants';

const KIND_LITERALS = sql.raw(INTERESTED_PARTY_KINDS.map((kind) => `'${kind}'`).join(', '));

export const INTERESTED_PARTY_NAME_UNIQUE = 'interested_parties_organization_name_uq';

/** A party a requirement is owed to, named once per risk scope. */
export const interestedParties = pgTable('interested_parties', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  organizationId: uuid('organization_id').notNull(),
  name: text('name').notNull(),
  nameFolded: text('name_folded').generatedAlwaysAs(sql`fold_text(name)`),
  description: text('description'),
  kind: text('kind').$type<InterestedPartyKind>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique('interested_parties_id_tenant_id_uq').on(table.id, table.tenantId),
  unique(INTERESTED_PARTY_NAME_UNIQUE).on(table.organizationId, table.nameFolded),
  foreignKey({
    name: 'interested_parties_organization_tenant_fk',
    columns: [table.organizationId, table.tenantId],
    foreignColumns: [organizations.id, organizations.tenantId],
  }).onDelete('cascade'),
  index('interested_parties_organization_tenant_idx').on(table.organizationId, table.tenantId),
  check('interested_parties_kind_ck', sql`${table.kind} IN (${KIND_LITERALS})`),
]);

defineSecurityPolicies(interestedParties, tenantIsolationPolicy);

/** Both ends belong to one risk scope, which the requirements service checks and the database does not. */
export const requirementInterestedParties = pgTable('requirement_interested_parties', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  requirementId: uuid('requirement_id').notNull(),
  interestedPartyId: uuid('interested_party_id').notNull(),
}, (table) => [
  primaryKey({ name: 'requirement_interested_parties_pk', columns: [table.requirementId, table.interestedPartyId] }),
  foreignKey({
    name: 'requirement_interested_parties_requirement_fk',
    columns: [table.requirementId, table.tenantId],
    foreignColumns: [requirements.id, requirements.tenantId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'requirement_interested_parties_party_fk',
    columns: [table.interestedPartyId, table.tenantId],
    foreignColumns: [interestedParties.id, interestedParties.tenantId],
  }).onDelete('cascade'),
  index('requirement_interested_parties_party_idx').on(table.interestedPartyId),
]);

defineSecurityPolicies(requirementInterestedParties, tenantIsolationPolicy);
