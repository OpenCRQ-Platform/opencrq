import type { FindingSourceCallRefusal, UnappliedObservationOutcome } from './constants';
import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { defineSecurityPolicies, tenantIsolationPolicy } from '../../security';
import { findingSourceRegistrations } from '../supporting-assets/schema';
import { tenants } from '../tenants';
import { FINDING_SOURCE_CALL_REFUSAL_VALUES, UNAPPLIED_OBSERVATION_OUTCOME_VALUES } from './constants';

const literals = (values: ReadonlyArray<string>) => sql.raw(values.map((value) => `'${value}'`).join(', '));

/**
 * One call of a pushed source, kept for `FINDING_SOURCE_ACTIVITY_RETENTION_DAYS`: how its messages
 * were answered, or why the whole call was refused.
 */
export const findingSourceCalls = pgTable('finding_source_calls', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  registrationId: uuid('registration_id').notNull(),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  accepted: integer('accepted').notNull().default(0),
  ignored: integer('ignored').notNull().default(0),
  assetUnknown: integer('asset_unknown').notNull().default(0),
  refused: integer('refused').notNull().default(0),
  /** Set on a call that applied none of its messages, whose counts then stay at zero. */
  callRefusal: text('call_refusal').$type<FindingSourceCallRefusal>(),
}, (table) => [
  foreignKey({
    name: 'finding_source_calls_registration_tenant_fk',
    columns: [table.registrationId, table.tenantId],
    foreignColumns: [findingSourceRegistrations.id, findingSourceRegistrations.tenantId],
  }).onDelete('cascade'),
  index('finding_source_calls_registration_received_idx').on(table.tenantId, table.registrationId, table.receivedAt.desc().nullsFirst()),
  index('finding_source_calls_received_idx').on(table.tenantId, table.receivedAt),
  check('finding_source_calls_call_refusal_ck', sql`${table.callRefusal} IN (${literals(FINDING_SOURCE_CALL_REFUSAL_VALUES)})`),
]);

defineSecurityPolicies(findingSourceCalls, tenantIsolationPolicy);

/** A message of a pushed source that changed nothing, with why, kept as long as its call. */
export const findingSourceUnappliedMessages = pgTable('finding_source_unapplied_messages', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  registrationId: uuid('registration_id').notNull(),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  /** Null for a closing, which has none, and for an item that names no readable id. */
  messageId: text('message_id'),
  outcome: text('outcome').notNull().$type<UnappliedObservationOutcome>(),
  /** The refusal code, or on a message whose asset is unknown why its hints named none, null when they named nothing. */
  reason: text('reason'),
  /** What a message whose asset is unknown named its asset by, cut to `UNAPPLIED_SENT_MAX_LENGTH`. */
  sourceAssetId: text('source_asset_id'),
  hints: text('hints'),
}, (table) => [
  foreignKey({
    name: 'finding_source_unapplied_messages_registration_tenant_fk',
    columns: [table.registrationId, table.tenantId],
    foreignColumns: [findingSourceRegistrations.id, findingSourceRegistrations.tenantId],
  }).onDelete('cascade'),
  index('finding_source_unapplied_messages_registration_received_idx').on(table.tenantId, table.registrationId, table.receivedAt.desc().nullsFirst()),
  index('finding_source_unapplied_messages_received_idx').on(table.tenantId, table.receivedAt),
  check('finding_source_unapplied_messages_outcome_ck', sql`${table.outcome} IN (${literals(UNAPPLIED_OBSERVATION_OUTCOME_VALUES)})`),
]);

defineSecurityPolicies(findingSourceUnappliedMessages, tenantIsolationPolicy);

/**
 * Every name a tenant's findings or assets were reported under: a connector, a sender that
 * authenticated, or the tool a sender relays. A row is added by the first message naming it and is
 * never edited by hand.
 */
export const knownSources = pgTable('sources', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  /** Null for a name with no logo of its own: it is shown with the generic mark. */
  logo: text('logo'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique('sources_tenant_name_uq').on(table.tenantId, table.name),
]);

defineSecurityPolicies(knownSources, tenantIsolationPolicy);
