import { t } from '@lingui/core/macro';
import type { ExpectationFunction, FindingDefinitionKind, MappingChange, MappingChangeCause, MappingEffect, MappingOrigin, MappingRuleMode, ObservationSource } from '@app/module/client';
import { getConnectorNameBySource } from '../integrations';
import { productName } from '../xtm/xtm-counterparts';

export const definitionKindLabel = (kind: FindingDefinitionKind): string => {
  switch (kind) {
    case 'vulnerability': return t`Vulnerability`;
    case 'misconfiguration': return t`Misconfiguration`;
    case 'attack_simulation': return t`Attack simulation`;
    case 'compliance_check': return t`Compliance check`;
    default: return kind satisfies never;
  }
};

export const testsFunctionLabel = (fn: ExpectationFunction): string => {
  switch (fn) {
    case 'prevent': return t`Prevent`;
    case 'detect': return t`Detect`;
    default: return fn satisfies never;
  }
};

/** A layer reads as a layer, so the effect names which of the two it acts on. */
export const mappingEffectLabel = (effect: MappingEffect, isLayer: boolean): string => {
  switch (effect) {
    case 'fails': return isLayer ? t`Fails the layer` : t`Fails the control`;
    case 'measures': return isLayer ? t`Measures the layer` : t`Measures the control`;
    case 'votes': return t`Votes on its tested efficacy`;
    default: return effect satisfies never;
  }
};

export const mappingChangeLabel = (change: MappingChange): string => {
  switch (change) {
    case 'added': return t`Added`;
    case 'removed': return t`Removed`;
    case 'restored': return t`Restored`;
    case 'fell': return t`Fell`;
    default: return change satisfies never;
  }
};

export const mappingCauseLabel = (cause: MappingChangeCause): string => {
  switch (cause) {
    case 'carried_over': return t`At the upgrade`;
    case 'definition_filed': return t`First finding filed`;
    case 'rule_created': return t`Rule created`;
    case 'rule_edited': return t`Rule edited`;
    case 'rule_enabled': return t`Rule enabled`;
    case 'rule_disabled': return t`Rule disabled`;
    case 'rule_deleted': return t`Rule deleted`;
    case 'removed_by_user': return t`Removed by a user`;
    case 'restored_by_user': return t`Restored by a user`;
    case 'source_asserted': return t`Asserted by a source`;
    case 'source_closed': return t`Source observation closed`;
    case 'source_changed': return t`No longer sent by the source`;
    case 'rule_replaces_sources': return t`A rule replaces the sources`;
    case 'rule_applied': return t`Applied by a rule`;
    case 'rule_no_longer_applies': return t`A rule no longer applies`;
    default: return cause satisfies never;
  }
};

/** What a rule's mode does, read in the tooltip of an origin naming the rule. */
export const ruleModeHint = (mode: MappingRuleMode): string => (mode === 'add'
  ? t`Add: its controls and techniques join what the sources of this finding say.`
  : t`Replace: what the sources of this finding say no longer counts. The rules that target it decide alone.`);

export const mappingSourceName = (source: ObservationSource): string => {
  if (source === 'manual') {
    return t`Added by hand`;
  }
  if (source === 'unknown') {
    return t`Deleted connector`;
  }
  return source === 'xtm_one' ? productName('xtmone') : getConnectorNameBySource(source) ?? source;
};

/** The rules and sources asserting a value of a definition's mapping, by name. */
export const mappingOriginsText = (origins: ReadonlyArray<{ kind: MappingOrigin, ruleName: string | null, source: ObservationSource | null }>): string =>
  origins.map((origin) => (origin.kind === 'rule' ? origin.ruleName ?? '' : mappingSourceName(origin.source ?? 'unknown'))).join(', ');
