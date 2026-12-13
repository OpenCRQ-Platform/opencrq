import type { LegacyPair, MappingRuleInput } from '@app/module';
import { conditionOfLegacyPair } from '@app/module';

/** A rule counting one kind of misconfiguration against a control, written as the drawer writes it. */
export const legacyRuleInput = ({ check, kind, ...rule }: LegacyPair & Omit<MappingRuleInput, 'condition' | 'measures' | 'reach'>): MappingRuleInput =>
  ({ ...rule, condition: conditionOfLegacyPair({ check, kind }), measures: false, reach: null });
