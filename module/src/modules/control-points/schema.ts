import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { DependencyRuleNamePatternKind } from '../asset-dependencies/rule-matching';
import type { ControlPointAttachmentOrigin, MeasurementRuleType } from './constants';
import { defineSecurityPolicies, tenantIsolationPolicy } from '../../security';
import { controlCapabilities } from '../controls/capability/schema';
import { integrationSettings } from '../integration-settings/schema';
import { tenants } from '../tenants';
import { CONTROL_POINT_ATTACHMENT_ORIGINS, MEASUREMENT_RULE_TYPES } from './constants';

const literals = (values: ReadonlyArray<string>) => sql.raw(values.map((value) => `'${value}'`).join(', '));

/**
 * An OpenAEV scenario as the sync last read it, the only OpenAEV object whose id survives a rerun:
 * each simulation launched from it is one run. `goneAt` is set once OpenAEV no longer has it; its
 * attachments and verdicts stay.
 */
export const openaevControlPoints = pgTable('openaev_control_points', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id').notNull(),
  openaevTenantId: text('openaev_tenant_id').notNull(),
  openaevScenarioId: text('openaev_scenario_id').notNull(),
  name: text('name').notNull(),
  nameFolded: text('name_folded').generatedAlwaysAs(sql`fold_text(name)`),
  /** The names of the scenario's OpenAEV tags. */
  tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
  /** The injector of each of its injects, once each. */
  injectorTypes: text('injector_types').array().notNull().default(sql`'{}'::text[]`),
  /** OpenAEV's recurrence expression, a cron or a period, which OpenAEV alone schedules on. */
  recurrence: text('recurrence'),
  recurrenceStart: timestamp('recurrence_start', { withTimezone: true, mode: 'date' }),
  recurrenceEnd: timestamp('recurrence_end', { withTimezone: true, mode: 'date' }),
  /** The latest finished simulation launched from it that a sync read, and when it ended. */
  lastSimulationId: text('last_simulation_id'),
  lastRunAt: timestamp('last_run_at', { withTimezone: true, mode: 'date' }),
  goneAt: timestamp('gone_at', { withTimezone: true, mode: 'date' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  unique('openaev_control_points_id_tenant_id_uq').on(table.id, table.tenantId),
  uniqueIndex('openaev_control_points_scenario_idx').on(table.tenantId, table.connectorId, table.openaevScenarioId),
  foreignKey({
    name: 'openaev_control_points_connector_tenant_fk',
    columns: [table.connectorId, table.tenantId],
    foreignColumns: [integrationSettings.id, integrationSettings.tenantId],
  }).onDelete('cascade'),
]);

defineSecurityPolicies(openaevControlPoints, tenantIsolationPolicy);

/**
 * A rule attaches every OpenAEV scenario matching all its set conditions to one control or layer,
 * which an injector must be able to read. The attachments it makes carry its id, and the first rule
 * by name holds a pair several rules match. `isDefault` marks the tenant's built-in rule, which can
 * be disabled and not removed.
 */
export const measurementRules = pgTable('measurement_rules', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  type: text('type').notNull().$type<MeasurementRuleType>(),
  capabilityId: uuid('capability_id').notNull().references(() => controlCapabilities.id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(true),
  isDefault: boolean('is_default').notNull().default(false),
  /** Matched case-insensitively against the scenario's name. */
  namePattern: text('name_pattern'),
  namePatternKind: text('name_pattern_kind').$type<DependencyRuleNamePatternKind>(),
  /** The name of an OpenAEV tag the scenario carries, case aside. */
  tag: text('tag'),
  /** An injector type one of the scenario's injects runs. */
  injectorType: text('injector_type'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  unique('measurement_rules_id_tenant_id_uq').on(table.id, table.tenantId),
  unique('measurement_rules_tenant_name_uq').on(table.tenantId, table.name),
  uniqueIndex('measurement_rules_tenant_default_idx').on(table.tenantId).where(sql`${table.isDefault}`),
  index('measurement_rules_capability_idx').on(table.capabilityId),
  check('measurement_rules_type_ck', sql`${table.type} IN (${literals(MEASUREMENT_RULE_TYPES)})`),
  check('measurement_rules_pattern_pair_ck', sql`(${table.namePattern} IS NULL) = (${table.namePatternKind} IS NULL)`),
  check('measurement_rules_pattern_kind_ck', sql`${table.namePatternKind} IN ('glob', 'regex')`),
  check('measurement_rules_condition_ck', sql`num_nonnulls(${table.namePattern}, ${table.tag}, ${table.injectorType}) > 0`),
]);

defineSecurityPolicies(measurementRules, tenantIsolationPolicy);

/**
 * The OpenAEV scenarios that measure a control or a layer: a verdict counts for it only through one
 * of them, or as a one-off test with no scenario. `ruleId` names the rule that made a `rule`
 * attachment; a person's attachment has none, and no rule rewrites or removes it.
 */
export const controlPointAttachments = pgTable('control_point_attachments', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  controlPointId: uuid('control_point_id').notNull(),
  capabilityId: uuid('capability_id').notNull().references(() => controlCapabilities.id, { onDelete: 'cascade' }),
  origin: text('origin').notNull().$type<ControlPointAttachmentOrigin>(),
  ruleId: uuid('rule_id'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ name: 'control_point_attachments_pk', columns: [table.controlPointId, table.capabilityId] }),
  foreignKey({
    name: 'control_point_attachments_control_point_fk',
    columns: [table.controlPointId, table.tenantId],
    foreignColumns: [openaevControlPoints.id, openaevControlPoints.tenantId],
  }).onDelete('cascade'),
  foreignKey({
    name: 'control_point_attachments_rule_fk',
    columns: [table.ruleId, table.tenantId],
    foreignColumns: [measurementRules.id, measurementRules.tenantId],
  }).onDelete('cascade'),
  index('control_point_attachments_capability_idx').on(table.capabilityId),
  index('control_point_attachments_rule_idx').on(table.ruleId, table.tenantId),
  check('control_point_attachments_origin_ck', sql`${table.origin} IN (${literals(CONTROL_POINT_ATTACHMENT_ORIGINS)})`),
  check('control_point_attachments_rule_ck', sql`(${table.origin} = 'rule') = (${table.ruleId} IS NOT NULL)`),
]);

defineSecurityPolicies(controlPointAttachments, tenantIsolationPolicy);

/** A pair a person detached: no rule attaches it again until a person attaches it. */
export const controlPointSuppressions = pgTable('control_point_suppressions', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  controlPointId: uuid('control_point_id').notNull(),
  capabilityId: uuid('capability_id').notNull().references(() => controlCapabilities.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ name: 'control_point_suppressions_pk', columns: [table.controlPointId, table.capabilityId] }),
  foreignKey({
    name: 'control_point_suppressions_control_point_fk',
    columns: [table.controlPointId, table.tenantId],
    foreignColumns: [openaevControlPoints.id, openaevControlPoints.tenantId],
  }).onDelete('cascade'),
  index('control_point_suppressions_capability_idx').on(table.capabilityId),
]);

defineSecurityPolicies(controlPointSuppressions, tenantIsolationPolicy);
