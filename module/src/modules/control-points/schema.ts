import { sql } from 'drizzle-orm';
import { boolean, check, doublePrecision, foreignKey, index, integer, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { CatalogueEdgeFunction } from '../controls/capability/constants';
import type { MappingChange, MappingChangeCause, MappingOrigin, MappingRuleMode, MappingRuleTextMatch, MeasurementRuleType } from './constants';
import type { ExpectationFunction, FindingDefinitionKind, MisconfigurationCheck, MisconfigurationDefectKind, ObservationSource, TechniqueRole } from '../supporting-assets/constants';
import { defineSecurityPolicies, tenantIsolationPolicy } from '../../security';
import {
  EXPECTATION_FUNCTION_VALUES,
  FINDING_DEFINITION_KIND_VALUES,
  MISCONFIGURATION_CHECK_VALUES,
  MISCONFIGURATION_DEFECT_KIND_VALUES,
  TECHNIQUE_ROLE_VALUES,
  TEST_FINDING_KIND_VALUES,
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
  MAPPING_RULE_MODES,
  MAPPING_RULE_SOURCE_MAX_LENGTH,
  MAPPING_RULE_TEXT_MATCHES,
  MAPPING_RULE_TEXT_MAX_LENGTH,
  MEASUREMENT_RULE_TYPES,
} from './constants';

const literals = (values: ReadonlyArray<string>) => sql.raw(values.map((value) => `'${value}'`).join(', '));

/**
 * A mapping rule on one control or layer: the finding definitions its condition targets touch it. A
 * rule naming several controls is one row per control, sharing `ruleGroupId`, name, condition and
 * mode. A `misconfiguration` rule also holds the check and kind the engine still reads it by.
 */
export const measurementRules = pgTable('measurement_rules', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  ruleGroupId: uuid('rule_group_id').notNull(),
  name: text('name').notNull(),
  type: text('type').notNull().$type<MeasurementRuleType>(),
  capabilityId: uuid('capability_id').notNull().references(() => controlCapabilities.id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(true),
  /** The source reporting the misconfiguration, a check today. */
  misconfigurationCheck: text('misconfiguration_check').$type<MisconfigurationCheck>(),
  misconfigurationKind: text('misconfiguration_kind').$type<MisconfigurationDefectKind>(),
  /** The condition on the definitions, every part optional and at least one set. */
  source: text('source').$type<ObservationSource>(),
  subSource: text('sub_source'),
  definitionKind: text('kind').$type<FindingDefinitionKind>(),
  codeMatch: text('code_match').$type<MappingRuleTextMatch>(),
  codeValue: text('code_value'),
  nameMatch: text('name_match').$type<MappingRuleTextMatch>(),
  nameValue: text('name_value'),
  testsFamily: text('tests_family'),
  testsFunction: text('tests_function').$type<ExpectationFunction>(),
  /** The cell an attack is recognized by, each level matched alone. */
  testsCapabilityId: uuid('tests_capability_id').references(() => controlCapabilities.id, { onDelete: 'cascade' }),
  testsTechnique: text('tests_technique'),
  testsProcedureId: text('tests_procedure_id'),
  mode: text('mode').notNull().default('add').$type<MappingRuleMode>(),
  /** The definitions' passes speak for `reach` of their asset on the control or layer. */
  measures: boolean('measures').notNull().default(false),
  reach: doublePrecision('reach'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  unique('measurement_rules_id_tenant_id_uq').on(table.id, table.tenantId),
  unique('measurement_rules_tenant_name_uq').on(table.tenantId, table.name, table.capabilityId),
  uniqueIndex('measurement_rules_misconfiguration_idx')
    .on(table.tenantId, table.misconfigurationCheck, table.misconfigurationKind, table.capabilityId)
    .where(sql`${table.type} = 'misconfiguration'`),
  index('measurement_rules_capability_idx').on(table.capabilityId),
  index('measurement_rules_group_idx').on(table.ruleGroupId),
  index('measurement_rules_definition_idx').on(table.tenantId, table.definitionKind),
  index('measurement_rules_tests_capability_idx').on(table.testsCapabilityId).where(sql`${table.testsCapabilityId} IS NOT NULL`),
  check('measurement_rules_type_ck', sql`${table.type} IN (${literals(MEASUREMENT_RULE_TYPES)})`),
  check('measurement_rules_misconfiguration_check_ck', sql`${table.misconfigurationCheck} IN (${literals(MISCONFIGURATION_CHECK_VALUES)})`),
  check('measurement_rules_misconfiguration_kind_ck', sql`${table.misconfigurationKind} IN (${literals(MISCONFIGURATION_DEFECT_KIND_VALUES)})`),
  check('measurement_rules_kind_ck', sql`${table.definitionKind} IN (${literals(FINDING_DEFINITION_KIND_VALUES)})`),
  check('measurement_rules_tests_function_ck', sql`${table.testsFunction} IN (${literals(EXPECTATION_FUNCTION_VALUES)})`),
  check('measurement_rules_source_ck', sql`char_length(${table.source}) BETWEEN 1 AND ${sql.raw(String(MAPPING_RULE_SOURCE_MAX_LENGTH))}`),
  check('measurement_rules_sub_source_ck', sql`char_length(${table.subSource}) BETWEEN 1 AND ${sql.raw(String(MAPPING_RULE_SOURCE_MAX_LENGTH))}`),
  check('measurement_rules_code_ck', sql`(${table.codeMatch} IS NULL) = (${table.codeValue} IS NULL)
    AND ${table.codeMatch} IN (${literals(MAPPING_RULE_TEXT_MATCHES)})
    AND char_length(${table.codeValue}) BETWEEN 1 AND ${sql.raw(String(MAPPING_RULE_TEXT_MAX_LENGTH))}`),
  check('measurement_rules_name_ck', sql`(${table.nameMatch} IS NULL) = (${table.nameValue} IS NULL)
    AND ${table.nameMatch} IN (${literals(MAPPING_RULE_TEXT_MATCHES)})
    AND char_length(${table.nameValue}) BETWEEN 1 AND ${sql.raw(String(MAPPING_RULE_TEXT_MAX_LENGTH))}`),
  check('measurement_rules_mode_ck', sql`${table.mode} IN (${literals(MAPPING_RULE_MODES)})`),
  check('measurement_rules_tests_ck', sql`${table.definitionKind} IN (${literals(TEST_FINDING_KIND_VALUES)}) OR (${table.testsFamily} IS NULL AND ${table.testsFunction} IS NULL)`),
  check('measurement_rules_attack_ck', sql`coalesce(${table.definitionKind} = 'attack_simulation', false) OR num_nonnulls(${table.testsCapabilityId}, ${table.testsTechnique}, ${table.testsProcedureId}) = 0`),
  check('measurement_rules_reach_ck', sql`CASE WHEN ${table.measures} THEN coalesce(${table.reach} BETWEEN 0 AND 1, false) ELSE ${table.reach} IS NULL END`),
  check('measurement_rules_condition_ck', sql`num_nonnulls(${table.source}, ${table.subSource}, ${table.definitionKind}, ${table.codeValue}, ${table.nameValue}, ${table.testsFamily}, ${table.testsFunction}, ${table.testsCapabilityId}, ${table.testsTechnique}, ${table.testsProcedureId}) > 0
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
 * `apply_mapping_rules` triggers and by `mapping_call_derive`, from what the definition's open
 * observations carry.
 */
export const findingDefinitionMappings = pgTable('finding_definition_mappings', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  definitionId: uuid('definition_id').notNull(),
  capabilityId: uuid('capability_id').notNull().references(() => controlCapabilities.id, { onDelete: 'cascade' }),
  techniqueExternalId: text('technique_external_id'),
  function: text('function').$type<CatalogueEdgeFunction>(),
  /** The procedure an attack played on the technique, by its source's id, and the role the technique takes. */
  procedureId: text('procedure_id'),
  techniqueRole: text('technique_role').$type<TechniqueRole>(),
  measures: boolean('measures').notNull().default(false),
  reach: doublePrecision('reach'),
  origin: text('origin').notNull().$type<MappingOrigin>(),
  /** It outlives its rule, whose name it keeps as an observation carrying it last entered. */
  ruleId: uuid('rule_id'),
  ruleName: text('rule_name'),
  ruleMode: text('rule_mode').$type<MappingRuleMode>(),
  source: text('source').$type<ObservationSource>(),
  lastAssertedAt: timestamp('last_asserted_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  unique('finding_definition_mappings_value_uq')
    .on(table.definitionId, table.capabilityId, table.techniqueExternalId, table.function, table.procedureId, table.techniqueRole, table.origin, table.ruleId, table.source)
    .nullsNotDistinct(),
  index('finding_definition_mappings_tenant_definition_idx').on(table.tenantId, table.definitionId),
  index('finding_definition_mappings_capability_idx').on(table.capabilityId),
  foreignKey({
    name: 'finding_definition_mappings_definition_fk',
    columns: [table.definitionId, table.tenantId],
    foreignColumns: [findingDefinitions.id, findingDefinitions.tenantId],
  }).onDelete('cascade'),
  check('finding_definition_mappings_origin_ck', sql`${table.origin} IN (${literals(MAPPING_ORIGIN_VALUES)})`),
  check('finding_definition_mappings_function_ck', sql`${table.function} IN (${literals(CATALOGUE_EDGE_FUNCTIONS)})`),
  check('finding_definition_mappings_rule_ck', sql`(${table.origin} = 'rule') = (${table.ruleId} IS NOT NULL)`),
  check('finding_definition_mappings_rule_name_ck', sql`(${table.origin} = 'rule') = (${table.ruleName} IS NOT NULL)`),
  check('finding_definition_mappings_rule_mode_ck', sql`(${table.origin} = 'rule') = (${table.ruleMode} IS NOT NULL)`),
  check('finding_definition_mappings_mode_ck', sql`${table.ruleMode} IN (${literals(MAPPING_RULE_MODES)})`),
  check('finding_definition_mappings_technique_role_ck', sql`${table.techniqueRole} IN (${literals(TECHNIQUE_ROLE_VALUES)})`),
  check('finding_definition_mappings_procedure_ck', sql`(${table.procedureId} IS NULL AND ${table.techniqueRole} IS NULL) OR ${table.techniqueExternalId} IS NOT NULL`),
  check('finding_definition_mappings_source_ck', sql`(${table.origin} = 'source') = (${table.source} IS NOT NULL)`),
]);

defineSecurityPolicies(findingDefinitionMappings, tenantIsolationPolicy);

/**
 * How many open observations of a definition carry each value of its mapping, per name, mode, measure
 * and reach they carry it with, which lets a call of the write path derive what it changed without
 * reading the definition's other observations. Written only by `apply_mapping_rules` and
 * `mapping_call_derive`, with the mapping. `latest_reported_at` never lies below the latest report of
 * its observations, but can lie above it once they left.
 */
export const findingDefinitionMappingCarriers = pgTable('finding_definition_mapping_carriers', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  definitionId: uuid('definition_id').notNull(),
  capabilityId: uuid('capability_id').notNull().references(() => controlCapabilities.id, { onDelete: 'cascade' }),
  techniqueExternalId: text('technique_external_id'),
  function: text('function').$type<CatalogueEdgeFunction>(),
  /** The procedure an attack played on the technique, by its source's id, and the role the technique takes. */
  procedureId: text('procedure_id'),
  techniqueRole: text('technique_role').$type<TechniqueRole>(),
  ruleId: uuid('rule_id'),
  ruleName: text('rule_name'),
  ruleMode: text('rule_mode').$type<MappingRuleMode>(),
  source: text('source').$type<ObservationSource>(),
  measures: boolean('measures').notNull(),
  reach: doublePrecision('reach'),
  carriers: integer('carriers').notNull(),
  latestReportedAt: timestamp('latest_reported_at', { withTimezone: true, mode: 'date' }).notNull(),
}, (table) => [
  unique('finding_definition_mapping_carriers_uq')
    .on(table.definitionId, table.capabilityId, table.techniqueExternalId, table.function, table.procedureId, table.techniqueRole, table.ruleId, table.source,
      table.ruleName, table.ruleMode, table.measures, table.reach)
    .nullsNotDistinct(),
  index('finding_definition_mapping_carriers_tenant_definition_idx').on(table.tenantId, table.definitionId),
  index('finding_definition_mapping_carriers_capability_idx').on(table.capabilityId),
  foreignKey({
    name: 'finding_definition_mapping_carriers_definition_fk',
    columns: [table.definitionId, table.tenantId],
    foreignColumns: [findingDefinitions.id, findingDefinitions.tenantId],
  }).onDelete('cascade'),
  check('finding_definition_mapping_carriers_technique_role_ck', sql`${table.techniqueRole} IN (${literals(TECHNIQUE_ROLE_VALUES)})`),
  check('finding_definition_mapping_carriers_procedure_ck', sql`(${table.procedureId} IS NULL AND ${table.techniqueRole} IS NULL) OR ${table.techniqueExternalId} IS NOT NULL`),
  check('finding_definition_mapping_carriers_owner_ck', sql`(${table.ruleId} IS NULL) <> (${table.source} IS NULL)`),
]);

defineSecurityPolicies(findingDefinitionMappingCarriers, tenantIsolationPolicy);

/**
 * The observations a call of the write path is about to write, held or not yet. Inserting them opens
 * the call (`mapping_call_begin`): the `apply_mapping_rules` triggers stay silent on them, and a
 * statement on any other observation fails. Deleting them derives the mapping once
 * (`mapping_call_derive`) and closes the call. A transaction that commits with a call open fails, so
 * the table never holds a committed row.
 */
export const findingDefinitionMappingCalls = pgTable('finding_definition_mapping_calls', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
}, (table) => [
  index('finding_definition_mapping_calls_tenant_idx').on(table.tenantId),
]);

defineSecurityPolicies(findingDefinitionMappingCalls, tenantIsolationPolicy);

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
  procedureId: text('procedure_id'),
  techniqueRole: text('technique_role').$type<TechniqueRole>(),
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
