import type { LegacyPair, MappingRuleCondition, MappingRuleControl, MappingRuleInput } from '@app/module';
import { conditionOfLegacyPair, EMPTY_MAPPING_RULE_CONDITION } from '@app/module';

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
