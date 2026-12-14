import type { EventOrigin, LegacyPair, MappingRuleCondition, MappingRuleControl, MappingRuleInput } from '@app/module';
import {
  conditionOfLegacyPair, EMPTY_MAPPING_RULE_CONDITION, findingDefinitionMappingChanges, findingDefinitionMappings, securityPlatformFamilies, securityPlatformFamilyControls,
} from '@app/module';
import { count, eq } from 'drizzle-orm';
import type { TestServices } from '../setup/test-context';
import { db } from '../setup/db';

interface OneControlRule {
  name: string,
  capabilityId: string,
  enabled: boolean,
  techniques?: MappingRuleControl['techniques'],
}

/** A rule counting one kind of misconfiguration against a control, written as the drawer writes it. */
export const legacyRuleInput = ({ check, kind, name, capabilityId, enabled, techniques }: LegacyPair & OneControlRule): MappingRuleInput => ({
  name,
  enabled,
  condition: conditionOfLegacyPair({ check, kind }),
  mode: 'add',
  controls: [{ capabilityId, measures: false, reach: null, techniques }],
});

/** A condition with only the given parts set. */
export const condition = (parts: Partial<MappingRuleCondition>): MappingRuleCondition => ({ ...EMPTY_MAPPING_RULE_CONDITION, ...parts });

/** A rule adding one control to the definitions `parts` targets, measuring nothing. */
export const ruleInput = (
  name: string,
  capabilityId: string,
  parts: Partial<MappingRuleCondition>,
  options: { mode?: MappingRuleInput['mode'], enabled?: boolean, measures?: number } = {},
): MappingRuleInput => ({
  name,
  enabled: options.enabled ?? true,
  condition: condition(parts),
  mode: options.mode ?? 'add',
  controls: [{ capabilityId, measures: options.measures !== undefined, reach: options.measures ?? null }],
});

/** Rules of the tenant mapping each security platform family's tests to the controls the catalogue says it implements. */
export const mapEveryFamilyByRules = async (services: TestServices, origin: EventOrigin): Promise<void> => {
  const rows = await db
    .select({ family: securityPlatformFamilies.platformTypeKey, capabilityId: securityPlatformFamilyControls.capabilityId })
    .from(securityPlatformFamilyControls)
    .innerJoin(securityPlatformFamilies, eq(securityPlatformFamilies.id, securityPlatformFamilyControls.familyId));
  const byFamily = Map.groupBy(rows, (row) => row.family);
  for (const [family, controls] of byFamily) {
    await services.withOrigin(origin).controlPoints.createMappingRule({
      name: `${family} family`,
      enabled: true,
      condition: condition({ kind: 'expectation', testsFamily: family }),
      mode: 'add',
      controls: controls.map((control) => ({ capabilityId: control.capabilityId, measures: false, reach: null })),
    });
  }
};

/** Every row of every definition's mapping, and how many lines its log holds, to compare across a sync. */
export const definitionMappingState = async (): Promise<{ rows: Array<string>, loggedChanges: number }> => {
  const mappings = findingDefinitionMappings;
  const rows = await db.select({
    definitionId: mappings.definitionId, capabilityId: mappings.capabilityId, techniqueExternalId: mappings.techniqueExternalId,
    function: mappings.function, origin: mappings.origin, measures: mappings.measures, reach: mappings.reach,
  }).from(mappings);
  const [{ loggedChanges }] = await db.select({ loggedChanges: count() }).from(findingDefinitionMappingChanges);
  return { rows: rows.map((row) => JSON.stringify(row)).sort(), loggedChanges };
};
