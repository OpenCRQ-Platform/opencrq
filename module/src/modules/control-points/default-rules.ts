import { newError } from '@app/utils';
import type { SeedFunction } from '../../seed-registry';
import { deriveSeedId } from '../../seed-ids';
import { registerSeed } from '../../seed-registry';
import { controlCapabilitiesData } from '../controls/capability/data/capabilities.generated';
import { seedControlCapabilities } from '../controls/capability/data/control-capabilities-seed';
import { tenants } from '../tenants/schema';
import { DEFAULT_MEASUREMENT_RULE, DEFAULT_MEASUREMENT_RULE_CATALOG_ID } from './constants';
import { measurementRules } from './schema';

const defaultRuleCapabilityId = (): string => {
  const capability = controlCapabilitiesData.find((row) => row.externalId === DEFAULT_MEASUREMENT_RULE.capabilityExternalId);
  if (capability === undefined) {
    throw newError('The default measurement rule targets a control the catalogue does not carry', { externalId: DEFAULT_MEASUREMENT_RULE.capabilityExternalId });
  }
  return capability.id;
};

export const defaultMeasurementRuleId = (tenantId: string): string => deriveSeedId(tenantId, DEFAULT_MEASUREMENT_RULE_CATALOG_ID);

/** The tenant's built-in rule: a scenario running the `tls-pqc` check measures post-quantum key exchange. */
export const buildDefaultMeasurementRuleRow = (tenantId: string): typeof measurementRules.$inferInsert => ({
  id: defaultMeasurementRuleId(tenantId),
  tenantId,
  name: DEFAULT_MEASUREMENT_RULE.name,
  type: 'openaev_scenario',
  capabilityId: defaultRuleCapabilityId(),
  enabled: true,
  isDefault: true,
  injectorType: DEFAULT_MEASUREMENT_RULE.injectorType,
});

/** Gives every tenant its default rule once; one a person disabled stays disabled. */
export const seedDefaultMeasurementRules: SeedFunction = async (db) => {
  const allTenants = await db.select({ id: tenants.id }).from(tenants);
  if (allTenants.length === 0) {
    return;
  }
  await db.insert(measurementRules).values(allTenants.map((tenant) => buildDefaultMeasurementRuleRow(tenant.id))).onConflictDoNothing();
};

registerSeed(seedDefaultMeasurementRules, { after: () => [seedControlCapabilities] });
