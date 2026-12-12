import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { CatalogueEdgeFunction } from '../controls/capability/constants';
import type { MeasurementRuleType } from './constants';
import type { MisconfigurationCheck, MisconfigurationDefectKind } from '../supporting-assets/constants';
import { defineSecurityPolicies, tenantIsolationPolicy } from '../../security';
import { MISCONFIGURATION_CHECK_VALUES, MISCONFIGURATION_DEFECT_KIND_VALUES } from '../supporting-assets/constants';
import { CATALOGUE_EDGE_FUNCTIONS } from '../controls/capability/constants';
import { controlCapabilities } from '../controls/capability/schema';
import { tenants } from '../tenants';
import { MEASUREMENT_RULE_TYPES } from './constants';

const literals = (values: ReadonlyArray<string>) => sql.raw(values.map((value) => `'${value}'`).join(', '));

/**
 * A `misconfiguration` rule makes one kind its source reports count against any control or layer.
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
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (table) => [
  unique('measurement_rules_id_tenant_id_uq').on(table.id, table.tenantId),
  unique('measurement_rules_tenant_name_uq').on(table.tenantId, table.name),
  uniqueIndex('measurement_rules_misconfiguration_idx')
    .on(table.tenantId, table.misconfigurationCheck, table.misconfigurationKind, table.capabilityId)
    .where(sql`${table.type} = 'misconfiguration'`),
  index('measurement_rules_capability_idx').on(table.capabilityId),
  check('measurement_rules_type_ck', sql`${table.type} IN (${literals(MEASUREMENT_RULE_TYPES)})`),
  check('measurement_rules_misconfiguration_check_ck', sql`${table.misconfigurationCheck} IN (${literals(MISCONFIGURATION_CHECK_VALUES)})`),
  check('measurement_rules_misconfiguration_kind_ck', sql`${table.misconfigurationKind} IN (${literals(MISCONFIGURATION_DEFECT_KIND_VALUES)})`),
  check('measurement_rules_condition_ck', sql`num_nonnulls(${table.misconfigurationCheck}, ${table.misconfigurationKind}) = 2`),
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
