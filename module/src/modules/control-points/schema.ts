import { sql } from 'drizzle-orm';
import { boolean, check, doublePrecision, foreignKey, index, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { CatalogueEdgeFunction } from '../controls/capability/constants';
import type { MappingChange, MappingChangeCause, MappingOrigin, MeasurementRuleType } from './constants';
import type { ExpectationFunction, FindingDefinitionKind, MisconfigurationCheck, MisconfigurationDefectKind, ObservationSource } from '../supporting-assets/constants';
import { defineSecurityPolicies, tenantIsolationPolicy } from '../../security';
import {
  EXPECTATION_FUNCTION_VALUES,
  FINDING_DEFINITION_KIND_VALUES,
  MISCONFIGURATION_CHECK_VALUES,
  MISCONFIGURATION_DEFECT_KIND_VALUES,
} from '../supporting-assets/constants';
import { findingDefinitions } from '../supporting-assets/schema';
import { CATALOGUE_EDGE_FUNCTIONS } from '../controls/capability/constants';
import { controlCapabilities } from '../controls/capability/schema';
import { tenants } from '../tenants';
import { users } from '../users';
import {
  MAPPING_CHANGE_CAUSE_VALUES,
  MAPPING_CHANGE_VALUES,
  MAPPING_ORIGIN_VALUES,
  MAPPING_RULE_CODE_PATTERN_MAX_LENGTH,
  MEASUREMENT_RULE_TYPES,
} from './constants';

const literals = (values: ReadonlyArray<string>) => sql.raw(values.map((value) => `'${value}'`).join(', '));

/**
 * A mapping rule: the finding definitions its condition targets touch its control or layer. A
 * `misconfiguration` rule also holds the check and kind the engine still reads it by.
 * `isDefault` marks the tenant's built-in rules, which can be disabled and not removed.
 */
export const measurementRules = pgTable('measurement_rules', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  type: text('type').notNull().$type<MeasurementRuleType>(),
  capabilityId: uuid('capability_id').notNull().references(() => controlCapabilities.id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(true),
  isDefault: boolean('is_default').notNull().default(false),
  /** The source reporting the misconfiguration, a check today. */
  misconfigurationCheck: text('misconfiguration_check').$type<MisconfigurationCheck>(),
  misconfigurationKind: text('misconfiguration_kind').$type<MisconfigurationDefectKind>(),
  /** The condition on the definitions: a kind, and optionally an identifier and what an expectation tests. */
  definitionKind: text('kind').$type<FindingDefinitionKind>(),
  codePattern: text('code_pattern'),
  testsFamily: text('tests_family'),
  testsFunction: text('tests_function').$type<ExpectationFunction>(),
  /** The definitions' passes speak for `reach` of their asset on the control or layer. */
  measures: boolean('measures').notNull().default(false),
  reach: doublePrecision('reach'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  unique('measurement_rules_id_tenant_id_uq').on(table.id, table.tenantId),
  unique('measurement_rules_tenant_name_uq').on(table.tenantId, table.name),
  uniqueIndex('measurement_rules_misconfiguration_idx')
    .on(table.tenantId, table.misconfigurationCheck, table.misconfigurationKind, table.capabilityId)
    .where(sql`${table.type} = 'misconfiguration'`),
  index('measurement_rules_capability_idx').on(table.capabilityId),
  index('measurement_rules_definition_idx').on(table.tenantId, table.definitionKind),
  check('measurement_rules_type_ck', sql`${table.type} IN (${literals(MEASUREMENT_RULE_TYPES)})`),
  check('measurement_rules_misconfiguration_check_ck', sql`${table.misconfigurationCheck} IN (${literals(MISCONFIGURATION_CHECK_VALUES)})`),
  check('measurement_rules_misconfiguration_kind_ck', sql`${table.misconfigurationKind} IN (${literals(MISCONFIGURATION_DEFECT_KIND_VALUES)})`),
  check('measurement_rules_kind_ck', sql`${table.definitionKind} IN (${literals(FINDING_DEFINITION_KIND_VALUES)})`),
  check('measurement_rules_tests_function_ck', sql`${table.testsFunction} IN (${literals(EXPECTATION_FUNCTION_VALUES)})`),
  check('measurement_rules_code_pattern_ck', sql`char_length(${table.codePattern}) BETWEEN 1 AND ${sql.raw(String(MAPPING_RULE_CODE_PATTERN_MAX_LENGTH))}`),
  check('measurement_rules_tests_ck', sql`${table.definitionKind} = 'expectation' OR (${table.testsFamily} IS NULL AND ${table.testsFunction} IS NULL)`),
  check('measurement_rules_reach_ck', sql`CASE WHEN ${table.measures} THEN coalesce(${table.reach} BETWEEN 0 AND 1, false) ELSE ${table.reach} IS NULL END`),
  check('measurement_rules_condition_ck', sql`${table.definitionKind} IS NOT NULL
    AND num_nonnulls(${table.misconfigurationCheck}, ${table.misconfigurationKind}) = CASE ${table.type} WHEN 'misconfiguration' THEN 2 ELSE 0 END`),
]);

defineSecurityPolicies(measurementRules, tenantIsolationPolicy);

/**
 * The techniques a misconfiguration rule says its defect opens on the asset carrying it, each through
 * one function of the rule's control or layer: a subset of that target's catalogue edges, kept by
 * external id. They place the defect on the asset's techniques and never reach the engine, which
 * keeps lowering the target on every technique it acts on.
 */
export const measurementRuleTechniques = pgTable('measurement_rule_techniques', {
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  ruleId: uuid('rule_id').notNull(),
  techniqueExternalId: text('technique_external_id').notNull(),
  function: text('function').notNull().$type<CatalogueEdgeFunction>(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ name: 'measurement_rule_techniques_pk', columns: [table.ruleId, table.techniqueExternalId, table.function] }),
  foreignKey({
    name: 'measurement_rule_techniques_rule_fk',
    columns: [table.ruleId, table.tenantId],
    foreignColumns: [measurementRules.id, measurementRules.tenantId],
  }).onDelete('cascade'),
  check('measurement_rule_techniques_function_ck', sql`${table.function} IN (${literals(CATALOGUE_EDGE_FUNCTIONS)})`),
]);

defineSecurityPolicies(measurementRuleTechniques, tenantIsolationPolicy);

/**
 * What a definition touches, one row per control or layer, or technique opened through one, and per
 * origin asserting it: a rule, or a source type, whose connections assert as one. Written only by the
 * `apply_mapping_rules` triggers, so every writer of a rule, a definition or an observation's effects
 * keeps it current.
 */
export const findingDefinitionMappings = pgTable('finding_definition_mappings', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  definitionId: uuid('definition_id').notNull(),
  capabilityId: uuid('capability_id').notNull().references(() => controlCapabilities.id, { onDelete: 'cascade' }),
  techniqueExternalId: text('technique_external_id'),
  function: text('function').$type<CatalogueEdgeFunction>(),
  measures: boolean('measures').notNull().default(false),
  reach: doublePrecision('reach'),
  origin: text('origin').notNull().$type<MappingOrigin>(),
  ruleId: uuid('rule_id'),
  source: text('source').$type<ObservationSource>(),
  lastAssertedAt: timestamp('last_asserted_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  unique('finding_definition_mappings_value_uq')
    .on(table.definitionId, table.capabilityId, table.techniqueExternalId, table.function, table.origin, table.ruleId, table.source)
    .nullsNotDistinct(),
  index('finding_definition_mappings_tenant_definition_idx').on(table.tenantId, table.definitionId),
  index('finding_definition_mappings_rule_idx').on(table.ruleId).where(sql`${table.ruleId} IS NOT NULL`),
  index('finding_definition_mappings_capability_idx').on(table.capabilityId),
  foreignKey({
    name: 'finding_definition_mappings_definition_fk',
    columns: [table.definitionId, table.tenantId],
    foreignColumns: [findingDefinitions.id, findingDefinitions.tenantId],
  }).onDelete('cascade'),
  // A rule takes its values with it through `apply_mapping_rules`, which logs each one falling.
  foreignKey({
    name: 'finding_definition_mappings_rule_fk',
    columns: [table.ruleId, table.tenantId],
    foreignColumns: [measurementRules.id, measurementRules.tenantId],
  }),
  check('finding_definition_mappings_origin_ck', sql`${table.origin} IN (${literals(MAPPING_ORIGIN_VALUES)})`),
  check('finding_definition_mappings_function_ck', sql`${table.function} IN (${literals(CATALOGUE_EDGE_FUNCTIONS)})`),
  check('finding_definition_mappings_rule_ck', sql`(${table.origin} = 'rule') = (${table.ruleId} IS NOT NULL)`),
  check('finding_definition_mappings_source_ck', sql`(${table.origin} = 'source') = (${table.source} IS NOT NULL)`),
]);

defineSecurityPolicies(findingDefinitionMappings, tenantIsolationPolicy);

/**
 * A value the tenant took out of a definition's mapping, whatever origin asserts it: a control or
 * layer, which takes the techniques opened through it along, or one technique through it.
 */
export const findingDefinitionMappingRemovals = pgTable('finding_definition_mapping_removals', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  definitionId: uuid('definition_id').notNull(),
  capabilityId: uuid('capability_id').notNull().references(() => controlCapabilities.id, { onDelete: 'cascade' }),
  techniqueExternalId: text('technique_external_id'),
  removedBy: uuid('removed_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  unique('finding_definition_mapping_removals_value_uq').on(table.definitionId, table.capabilityId, table.techniqueExternalId).nullsNotDistinct(),
  index('finding_definition_mapping_removals_tenant_definition_idx').on(table.tenantId, table.definitionId),
  index('finding_definition_mapping_removals_capability_idx').on(table.capabilityId),
  index('finding_definition_mapping_removals_removed_by_idx').on(table.removedBy).where(sql`${table.removedBy} IS NOT NULL`),
  foreignKey({
    name: 'finding_definition_mapping_removals_definition_fk',
    columns: [table.definitionId, table.tenantId],
    foreignColumns: [findingDefinitions.id, findingDefinitions.tenantId],
  }).onDelete('cascade'),
]);

defineSecurityPolicies(findingDefinitionMappingRemovals, tenantIsolationPolicy);

/** It outlives the rule it names, whose name it keeps as it read then. */
export const findingDefinitionMappingChanges = pgTable('finding_definition_mapping_changes', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  definitionId: uuid('definition_id').notNull(),
  capabilityId: uuid('capability_id').notNull().references(() => controlCapabilities.id, { onDelete: 'cascade' }),
  techniqueExternalId: text('technique_external_id'),
  change: text('change').notNull().$type<MappingChange>(),
  cause: text('cause').notNull().$type<MappingChangeCause>(),
  origin: text('origin').$type<MappingOrigin>(),
  ruleId: uuid('rule_id'),
  ruleName: text('rule_name'),
  source: text('source').$type<ObservationSource>(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  index('finding_definition_mapping_changes_definition_idx')
    .on(table.tenantId, table.definitionId, table.createdAt.desc().nullsFirst(), table.id.desc().nullsFirst()),
  index('finding_definition_mapping_changes_capability_idx').on(table.capabilityId),
  index('finding_definition_mapping_changes_user_idx').on(table.userId).where(sql`${table.userId} IS NOT NULL`),
  foreignKey({
    name: 'finding_definition_mapping_changes_definition_fk',
    columns: [table.definitionId, table.tenantId],
    foreignColumns: [findingDefinitions.id, findingDefinitions.tenantId],
  }).onDelete('cascade'),
  check('finding_definition_mapping_changes_change_ck', sql`${table.change} IN (${literals(MAPPING_CHANGE_VALUES)})`),
  check('finding_definition_mapping_changes_cause_ck', sql`${table.cause} IN (${literals(MAPPING_CHANGE_CAUSE_VALUES)})`),
  check('finding_definition_mapping_changes_origin_ck', sql`${table.origin} IN (${literals(MAPPING_ORIGIN_VALUES)})`),
  check('finding_definition_mapping_changes_source_ck', sql`(${table.origin} = 'source') = (${table.source} IS NOT NULL)`),
]);

defineSecurityPolicies(findingDefinitionMappingChanges, tenantIsolationPolicy);
