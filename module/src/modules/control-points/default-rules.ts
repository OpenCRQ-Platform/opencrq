import { newError } from '@app/utils';
import type { DrizzleDB, Transaction } from '../../db';
import type { SeedFunction } from '../../seed-registry';
import { deriveSeedId } from '../../seed-ids';
import { registerSeed } from '../../seed-registry';
import { controlCapabilitiesData } from '../controls/capability/data/capabilities.generated';
import { seedControlCapabilities } from '../controls/capability/data/control-capabilities-seed';
import { tenants } from '../tenants/schema';
import { DEFAULT_MEASUREMENT_RULE, DEFAULT_MEASUREMENT_RULE_CATALOG_ID, DEFAULT_MISCONFIGURATION_RULES, DEFAULT_SCAN_MEASUREMENT_RULE } from './constants';
import { measurementRuleTechniques, measurementRules } from './schema';

const capabilityIdOf = (externalId: string): string => {
  const capability = controlCapabilitiesData.find((row) => row.externalId === externalId);
  if (capability === undefined) {
    throw newError('A default measurement rule targets a control the catalogue does not carry', { externalId });
  }
  return capability.id;
};

export const defaultMeasurementRuleId = (tenantId: string): string => deriveSeedId(tenantId, DEFAULT_MEASUREMENT_RULE_CATALOG_ID);

export const defaultScanMeasurementRuleId = (tenantId: string): string =>
  deriveSeedId(`${tenantId}:${DEFAULT_SCAN_MEASUREMENT_RULE.capabilityExternalId}`, DEFAULT_MEASUREMENT_RULE_CATALOG_ID);

export const defaultMisconfigurationRuleId = (tenantId: string, rule: { check: string, kind: string }): string =>
  deriveSeedId(`${tenantId}:${rule.check}:${rule.kind}`, DEFAULT_MEASUREMENT_RULE_CATALOG_ID);

/**
 * The tenant's built-in rules: a scenario running the `tls-pqc` check measures post-quantum key
 * exchange, one running the Nuclei scanner patch management, and each misconfiguration kind of
 * `DEFAULT_MISCONFIGURATION_RULES` counts against its control.
 */
export const buildDefaultMeasurementRuleRows = (tenantId: string): Array<typeof measurementRules.$inferInsert> => [
  {
    id: defaultMeasurementRuleId(tenantId),
    tenantId,
    name: DEFAULT_MEASUREMENT_RULE.name,
    type: 'openaev_scenario',
    capabilityId: capabilityIdOf(DEFAULT_MEASUREMENT_RULE.capabilityExternalId),
    enabled: true,
    isDefault: true,
    injectorType: DEFAULT_MEASUREMENT_RULE.injectorType,
  },
  {
    id: defaultScanMeasurementRuleId(tenantId),
    tenantId,
    name: DEFAULT_SCAN_MEASUREMENT_RULE.name,
    type: 'openaev_scenario',
    capabilityId: capabilityIdOf(DEFAULT_SCAN_MEASUREMENT_RULE.capabilityExternalId),
    enabled: true,
    isDefault: true,
    injectorType: DEFAULT_SCAN_MEASUREMENT_RULE.injectorType,
  },
  ...DEFAULT_MISCONFIGURATION_RULES.map((rule) => ({
    id: defaultMisconfigurationRuleId(tenantId, rule),
    tenantId,
    name: rule.name,
    type: 'misconfiguration' as const,
    capabilityId: capabilityIdOf(rule.capabilityExternalId),
    enabled: true,
    isDefault: true,
    misconfigurationCheck: rule.check,
    misconfigurationKind: rule.kind,
  })),
];

/** The techniques of the tenant's default misconfiguration rules, by the rules' derived ids. */
export const buildDefaultMeasurementRuleTechniqueRows = (tenantId: string): Array<typeof measurementRuleTechniques.$inferInsert> =>
  DEFAULT_MISCONFIGURATION_RULES.flatMap((rule) => rule.techniques.map((technique) => ({
    tenantId,
    ruleId: defaultMisconfigurationRuleId(tenantId, rule),
    techniqueExternalId: technique.techniqueExternalId,
    function: technique.function,
  })));

/**
 * Inserts the default rules the tenants lack, with their techniques. A rule already there keeps the
 * techniques its tenant left on it, none included.
 */
export const insertDefaultMeasurementRules = async (db: DrizzleDB | Transaction, tenantIds: ReadonlyArray<string>): Promise<void> => {
  if (tenantIds.length === 0) {
    return;
  }
  const inserted = new Set((await db.insert(measurementRules)
    .values(tenantIds.flatMap((tenantId) => buildDefaultMeasurementRuleRows(tenantId)))
    .onConflictDoNothing()
    .returning({ id: measurementRules.id })).map((row) => row.id));
  const techniques = tenantIds.flatMap((tenantId) => buildDefaultMeasurementRuleTechniqueRows(tenantId)).filter((row) => inserted.has(row.ruleId));
  if (techniques.length > 0) {
    await db.insert(measurementRuleTechniques).values(techniques).onConflictDoNothing();
  }
};

/** Gives every tenant its default rules once; one a person disabled stays disabled. */
export const seedDefaultMeasurementRules: SeedFunction = async (db) => {
  const allTenants = await db.select({ id: tenants.id }).from(tenants);
  await insertDefaultMeasurementRules(db, allTenants.map((tenant) => tenant.id));
};

registerSeed(seedDefaultMeasurementRules, { after: () => [seedControlCapabilities] });
