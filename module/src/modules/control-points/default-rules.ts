import { newError } from '@app/utils';
import type { DrizzleDB, Transaction } from '../../db';
import type { SeedFunction } from '../../seed-registry';
import type { MappingChangeCause } from './constants';
import { deriveSeedId } from '../../seed-ids';
import { registerSeed } from '../../seed-registry';
import { controlCapabilitiesData } from '../controls/capability/data/capabilities.generated';
import { seedControlCapabilities } from '../controls/capability/data/control-capabilities-seed';
import { tenants } from '../tenants/schema';
import { DEFAULT_FAMILY_RULES, DEFAULT_MEASUREMENT_RULE_CATALOG_ID, DEFAULT_MEASURES_RULE, DEFAULT_MISCONFIGURATION_RULES } from './constants';
import { setMappingCause } from './mapping-cause';
import { conditionOfLegacyPair } from './mapping-rules';
import { measurementRules, measurementRuleTechniques } from './schema';

const capabilityIdOf = (externalId: string): string => {
  const capability = controlCapabilitiesData.find((row) => row.externalId === externalId);
  if (capability === undefined) {
    throw newError('A default measurement rule targets a control the catalogue does not carry', { externalId });
  }
  return capability.id;
};

export const defaultMisconfigurationRuleId = (tenantId: string, rule: { check: string, kind: string }): string =>
  deriveSeedId(`${tenantId}:${rule.check}:${rule.kind}`, DEFAULT_MEASUREMENT_RULE_CATALOG_ID);

export const defaultFamilyRuleId = (tenantId: string, rule: { family: string, capabilityExternalId: string }): string =>
  deriveSeedId(`${tenantId}:family:${rule.family}:${rule.capabilityExternalId}`, DEFAULT_MEASUREMENT_RULE_CATALOG_ID);

export const defaultMeasuresRuleId = (tenantId: string): string =>
  deriveSeedId(`${tenantId}:measures:${DEFAULT_MEASURES_RULE.namespace}:${DEFAULT_MEASURES_RULE.capabilityExternalId}`, DEFAULT_MEASUREMENT_RULE_CATALOG_ID);

/**
 * The tenant's built-in rules: each misconfiguration kind of `DEFAULT_MISCONFIGURATION_RULES` counts
 * against its control, each family of security platforms names the controls it implements, and the
 * `tls-pqc` checks measure the post-quantum key exchange.
 */
export const buildDefaultMeasurementRuleRows = (tenantId: string): Array<typeof measurementRules.$inferInsert> => [
  ...DEFAULT_MISCONFIGURATION_RULES.map((rule) => {
    const condition = conditionOfLegacyPair(rule);
    return {
      id: defaultMisconfigurationRuleId(tenantId, rule),
      tenantId,
      name: rule.name,
      type: 'misconfiguration' as const,
      capabilityId: capabilityIdOf(rule.capabilityExternalId),
      enabled: true,
      isDefault: true,
      misconfigurationCheck: rule.check,
      misconfigurationKind: rule.kind,
      definitionKind: condition.kind,
      namespace: condition.namespace,
      codePattern: condition.codePattern,
    };
  }),
  ...DEFAULT_FAMILY_RULES.map((rule) => ({
    id: defaultFamilyRuleId(tenantId, rule),
    tenantId,
    name: `${rule.family} family: ${rule.capabilityExternalId}`,
    type: 'mapping' as const,
    capabilityId: capabilityIdOf(rule.capabilityExternalId),
    enabled: true,
    isDefault: true,
    definitionKind: 'expectation' as const,
    namespace: 'openaev',
    testsFamily: rule.family,
  })),
  {
    id: defaultMeasuresRuleId(tenantId),
    tenantId,
    name: DEFAULT_MEASURES_RULE.name,
    type: 'mapping' as const,
    capabilityId: capabilityIdOf(DEFAULT_MEASURES_RULE.capabilityExternalId),
    enabled: true,
    isDefault: true,
    definitionKind: 'expectation' as const,
    namespace: DEFAULT_MEASURES_RULE.namespace,
    measures: true,
    reach: DEFAULT_MEASURES_RULE.reach,
  },
];

/** The techniques of the tenant's default misconfiguration rules, by the rules' derived ids. */
export const buildDefaultMeasurementRuleTechniqueRows = (tenantId: string): Array<typeof measurementRuleTechniques.$inferInsert> =>
  DEFAULT_MISCONFIGURATION_RULES.flatMap((rule) => rule.techniques.map((technique) => ({
    tenantId,
    ruleId: defaultMisconfigurationRuleId(tenantId, rule),
    techniqueExternalId: technique.techniqueExternalId,
    function: technique.function,
  })));

const insertMissingDefaults = async (db: DrizzleDB | Transaction, tenantIds: ReadonlyArray<string>): Promise<void> => {
  const inserted = new Set((await db.insert(measurementRules)
    .values(tenantIds.flatMap((tenantId) => buildDefaultMeasurementRuleRows(tenantId)))
    .onConflictDoNothing()
    .returning({ id: measurementRules.id })).map((row) => row.id));
  const techniques = tenantIds.flatMap((tenantId) => buildDefaultMeasurementRuleTechniqueRows(tenantId)).filter((row) => inserted.has(row.ruleId));
  if (techniques.length > 0) {
    await db.insert(measurementRuleTechniques).values(techniques).onConflictDoNothing();
  }
};

/**
 * Inserts the default rules the tenants lack, with their techniques, which maps the definitions they
 * target. A rule already there keeps the techniques its tenant left on it, none included.
 */
export const insertDefaultMeasurementRules = async (
  db: DrizzleDB | Transaction,
  tenantIds: ReadonlyArray<string>,
  cause?: MappingChangeCause,
): Promise<void> => {
  if (tenantIds.length === 0) {
    return;
  }
  if (cause === undefined) {
    await insertMissingDefaults(db, tenantIds);
    return;
  }
  await db.transaction(async (tx) => {
    await setMappingCause(tx, cause);
    await insertMissingDefaults(tx, tenantIds);
  });
};

/**
 * Gives every tenant its default rules once; one a person disabled stays disabled. A rule the
 * catalogue adds later reaches the existing tenants as what the mapping carried over.
 */
export const seedDefaultMeasurementRules: SeedFunction = async (db) => {
  const allTenants = await db.select({ id: tenants.id }).from(tenants);
  await insertDefaultMeasurementRules(db, allTenants.map((tenant) => tenant.id), 'carried_over');
};

registerSeed(seedDefaultMeasurementRules, { after: () => [seedControlCapabilities] });
