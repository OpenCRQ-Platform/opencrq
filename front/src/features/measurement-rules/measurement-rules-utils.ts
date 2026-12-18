import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { CatalogueEdgeFunction, ExpectationFunction, FindingDefinitionKind, MappingRuleMode, MappingRuleTextMatch } from '@app/module/client';
import type { inferRouterOutputs } from '@trpc/server';
import type { CheckRef } from '../finding-detail/check-ref';
import { CVE_ID_PATTERN, hasRegularExpressionBackreference, isTestFindingKind, MAPPING_RULE_TEXT_MAX_LENGTH } from '@app/module/client';
import { checkRefOf } from '../finding-detail/check-ref';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type MeasurementRule = RouterOutputs['measurementRules']['listMeasurementRules'][number];
export type MappingRulePreview = RouterOutputs['measurementRules']['previewMappingRule'];
export type PreviewedUniqueFinding = MappingRulePreview['uniqueFindings'][number];
export type MappingRuleSources = RouterOutputs['measurementRules']['getMappingRuleSources'];

/** A technique a misconfiguration rule says its defect opens, through one function of its target. */
export interface RuleTechnique {
  techniqueExternalId: string,
  function: CatalogueEdgeFunction,
}

export const ruleTechniqueKey = (technique: RuleTechnique): string => `${technique.techniqueExternalId}:${technique.function}`;

export const isRuleTechniqueSelected = (selected: ReadonlyArray<RuleTechnique>, technique: RuleTechnique): boolean =>
  selected.some((candidate) => ruleTechniqueKey(candidate) === ruleTechniqueKey(technique));

export const toggleRuleTechnique = (selected: ReadonlyArray<RuleTechnique>, technique: RuleTechnique): Array<RuleTechnique> =>
  (isRuleTechniqueSelected(selected, technique)
    ? selected.filter((candidate) => ruleTechniqueKey(candidate) !== ruleTechniqueKey(technique))
    : [...selected, { techniqueExternalId: technique.techniqueExternalId, function: technique.function }]);

/** A layer reads after the control it belongs to, so two layers of the same name stay apart. */
export const targetLabel = (target: { name: string, parentName: string | null }): string =>
  (target.parentName === null ? target.name : `${target.parentName} · ${target.name}`);

/** The conditions a rule's When section adds one row at a time, `tests` holding the family and the function tested. */
export const RULE_CONDITION_KEYS = ['source', 'subSource', 'kind', 'code', 'name', 'tests'] as const;
export type RuleConditionKey = (typeof RULE_CONDITION_KEYS)[number];

export interface MeasurementRuleControlDraft {
  capabilityId: string | null,
  measures: boolean,
  /** The share of the asset a pass speaks for, in percent, while `measures`. */
  reachPercent: number | null,
  techniques: Array<RuleTechnique>,
}

export interface MeasurementRuleDraft {
  name: string,
  enabled: boolean,
  /** The condition rows shown, in the order they were added; a value outside them holds no condition. */
  conditions: Array<RuleConditionKey>,
  source: string | null,
  subSource: string | null,
  kind: FindingDefinitionKind | null,
  codeMatch: MappingRuleTextMatch,
  code: string,
  nameMatch: MappingRuleTextMatch,
  nameValue: string,
  testsFamily: string | null,
  testsFunction: ExpectationFunction | null,
  mode: MappingRuleMode,
  controls: Array<MeasurementRuleControlDraft>,
}

/**
 * A new rule asked for from a unique finding: its type, and its code when it has one, else its name,
 * both exact. Asked for from a control, only the control or layer it maps is chosen.
 */
export interface MeasurementRulePrefill {
  kind: FindingDefinitionKind | null,
  code: string | null,
  name: string,
  capabilityId?: string,
}

export const prefillOfDefinition = (definition: { kind: FindingDefinitionKind, code: string | null, name: string }): MeasurementRulePrefill =>
  ({ kind: definition.kind, code: definition.code, name: definition.name });

export const emptyControlDraft = (): MeasurementRuleControlDraft => ({ capabilityId: null, measures: false, reachPercent: null, techniques: [] });

/** The condition rows a rule holds, in the order the When section offers them. */
export const conditionKeysOf = (condition: MeasurementRule['condition']): Array<RuleConditionKey> => RULE_CONDITION_KEYS.filter((key) => (key === 'tests'
  ? condition.testsFamily !== null || condition.testsFunction !== null
  : condition[key] !== null));

const prefillDraft = (prefill: MeasurementRulePrefill): Partial<MeasurementRuleDraft> => {
  const controls = prefill.capabilityId === undefined ? {} : { controls: [{ ...emptyControlDraft(), capabilityId: prefill.capabilityId }] };
  if (prefill.kind === null) {
    return controls;
  }
  return prefill.code === null
    ? { name: prefill.name, conditions: ['kind', 'name'], kind: prefill.kind, nameMatch: 'exact', nameValue: prefill.name, ...controls }
    : { name: prefill.name, conditions: ['kind', 'code'], kind: prefill.kind, codeMatch: 'exact', code: prefill.code, ...controls };
};

export const draftOf = (rule: MeasurementRule | null, prefill?: MeasurementRulePrefill): MeasurementRuleDraft => ({
  name: rule?.name ?? '',
  enabled: rule?.enabled ?? true,
  conditions: rule === null ? [] : conditionKeysOf(rule.condition),
  source: rule?.condition.source ?? null,
  subSource: rule?.condition.subSource ?? null,
  kind: rule?.condition.kind ?? null,
  codeMatch: rule?.condition.code?.match ?? 'exact',
  code: rule?.condition.code?.value ?? '',
  nameMatch: rule?.condition.name?.match ?? 'exact',
  nameValue: rule?.condition.name?.value ?? '',
  testsFamily: rule?.condition.testsFamily ?? null,
  testsFunction: rule?.condition.testsFunction ?? null,
  mode: rule?.mode ?? 'add',
  controls: rule === null
    ? []
    : rule.controls.map((control) => ({
      capabilityId: control.capabilityId,
      measures: control.measures,
      reachPercent: control.reach === null ? null : Math.round(control.reach * 100),
      techniques: control.techniques.map(({ techniqueExternalId, function: fn }) => ({ techniqueExternalId, function: fn })),
    })),
  ...(rule === null && prefill !== undefined ? prefillDraft(prefill) : {}),
});

const textOrNull = (value: string | null): string | null => (value === null || value.trim() === '' ? null : value.trim());

export type ConditionDraft = Pick<MeasurementRuleDraft, 'conditions' | 'source' | 'subSource' | 'kind' | 'codeMatch' | 'code' | 'nameMatch' | 'nameValue' | 'testsFamily' | 'testsFunction'>;

/** The condition a draft sends: a row not shown or left blank holds no condition. */
export const conditionOfDraft = (draft: ConditionDraft) => {
  const shown = new Set(draft.conditions);
  const code = shown.has('code') ? textOrNull(draft.code) : null;
  const name = shown.has('name') ? textOrNull(draft.nameValue) : null;
  const testsFamily = shown.has('tests') ? draft.testsFamily : null;
  const testsFunction = shown.has('tests') ? draft.testsFunction : null;
  return {
    source: shown.has('source') ? textOrNull(draft.source) : null,
    subSource: shown.has('subSource') ? textOrNull(draft.subSource) : null,
    // Only a test tests a defence, so naming what it tests sets the type, an attack simulation unless the draft already names another test.
    kind: testsFamily !== null || testsFunction !== null
      ? (isTestFindingKind(draft.kind) ? draft.kind : 'attack_simulation' as const)
      : (shown.has('kind') ? draft.kind : null),
    code: code === null ? null : { match: draft.codeMatch, value: code },
    name: name === null ? null : { match: draft.nameMatch, value: name },
    testsFamily,
    testsFunction,
  };
};

export type RuleCondition = ReturnType<typeof conditionOfDraft>;

export const hasCondition = (condition: RuleCondition): boolean =>
  Object.values(condition).some((value) => value !== null);

/** A rule targets tests when its type says so, or when it names what they test. */
export const targetsExpectations = (condition: RuleCondition): boolean =>
  isTestFindingKind(condition.kind) || condition.testsFamily !== null || condition.testsFunction !== null;

/** Why a pattern cannot be previewed before the server is asked: too long, or referring back to a group. */
export type PatternRefusal = 'too-long' | 'backreference';

export const patternRefusalOf = (text: { match: MappingRuleTextMatch, value: string } | null): PatternRefusal | null => {
  if (text === null) {
    return null;
  }
  if (text.value.length > MAPPING_RULE_TEXT_MAX_LENGTH) {
    return 'too-long';
  }
  return text.match === 'regex' && hasRegularExpressionBackreference(text.value) ? 'backreference' : null;
};

/** The first code or name pattern refused, with whether it is a regular expression. */
export const conditionPatternRefusal = (condition: RuleCondition): { refusal: PatternRefusal, regex: boolean } | null => {
  for (const text of [condition.code, condition.name]) {
    const refusal = patternRefusalOf(text);
    if (refusal !== null && text !== null) {
      return { refusal, regex: text.match === 'regex' };
    }
  }
  return null;
};

/** A regular expression reads between slashes, so it never passes for an exact value. */
export const textConditionDisplay = (text: { match: MappingRuleTextMatch, value: string }): string =>
  (text.match === 'regex' ? `/${text.value}/` : text.value);

/** A condition column of the rules list, shown only when one rule of its card holds the condition. */
export const RULE_CONDITION_COLUMNS = ['source', 'subSource', 'kind', 'code', 'name', 'testsFamily', 'testsFunction'] as const;
export type RuleConditionColumn = (typeof RULE_CONDITION_COLUMNS)[number];

export const heldConditionColumns = (rules: ReadonlyArray<Pick<MeasurementRule, 'condition'>>): Array<RuleConditionColumn> =>
  RULE_CONDITION_COLUMNS.filter((column) => rules.some((rule) => rule.condition[column] !== null));

/** What the source filter reads on a rule: its source, or `any` when it names none. */
export const ANY_SOURCE = 'any';

export const ruleSourceValue = (rule: Pick<MeasurementRule, 'condition'>): string => rule.condition.source ?? ANY_SOURCE;

/** The slug `SourceStack` draws for a source type: none for a person, whom it draws as such. */
export const sourceSlugOf = (source: string): Array<string> => {
  if (source === 'manual') {
    return [];
  }
  return [source === 'xtm_one' ? 'xtmone' : source];
};

/** The source types a rule may name, each once: the observations' and the outside sources registered, never a deleted connector's. */
export const sourceOptionsOf = (sources: MappingRuleSources | undefined): Array<string> =>
  [...new Set([...(sources?.reported ?? []).map((row) => row.source), ...(sources?.registered ?? [])])]
    .filter((source) => source !== 'unknown')
    .sort();

/** The sub-sources the observations name, of the source chosen when there is one. */
export const subSourceOptionsOf = (sources: MappingRuleSources | undefined, source: string | null): Array<string> =>
  [...new Set((sources?.reported ?? [])
    .filter((row) => source === null || row.source === source)
    .flatMap((row) => (row.subSource === null ? [] : [row.subSource])))]
    .sort();

/** Where a previewed unique finding's page is: by its CVE, its check name or its check and kind, or the technique and function it tests. */
export type UniqueFindingAddress =
  | { type: 'cve', cveId: string }
  | { type: 'check', checkRef: CheckRef }
  | { type: 'technique', externalId: string, expectationType: 'detection' | 'prevention' }
  | null;

export const uniqueFindingAddressOf = (row: PreviewedUniqueFinding): UniqueFindingAddress => {
  if (row.kind === 'vulnerability' && row.code !== null && CVE_ID_PATTERN.test(row.code)) {
    return { type: 'cve', cveId: row.code };
  }
  const checkRef = checkRefOf({ checkName: row.checkName, check: row.check, kind: row.misconfigurationKind, detail: row.detail });
  if (checkRef !== null) {
    return { type: 'check', checkRef };
  }
  const [technique] = row.testsTechniques ?? [];
  if (technique !== undefined && row.testsFunction !== null) {
    return { type: 'technique', externalId: technique, expectationType: row.testsFunction === 'prevent' ? 'prevention' : 'detection' };
  }
  return null;
};

/** The rule a finding's mapping names: by the id of the rule, or of one of its controls. */
export const findRule = (rules: ReadonlyArray<MeasurementRule>, id: string): MeasurementRule | undefined =>
  rules.find((rule) => rule.id === id || rule.controls.some((control) => control.ruleId === id));

/** The control a rule counts against: its target, or the control its target layer belongs to. */
export const controlOfTarget = (capabilityId: string, targets: ReadonlyArray<{ id: string, parentId: string | null }>): string =>
  targets.find((target) => target.id === capabilityId)?.parentId ?? capabilityId;

/** The controls the rules count against, each once, to choose one from. */
export const countsAgainstOptions = (
  rules: ReadonlyArray<{ capabilityId: string }>,
  targets: ReadonlyArray<{ id: string, externalId: string, name: string, parentId: string | null }>,
): Array<{ value: string, label: string }> => {
  const controlIds = new Set(rules.map((rule) => controlOfTarget(rule.capabilityId, targets)));
  return targets
    .filter((target) => controlIds.has(target.id))
    .map((target) => ({ value: target.id, label: `${target.externalId} ${target.name}` }))
    .sort((one, other) => one.label.localeCompare(other.label));
};

/** The rules a list filter keeps: each filter set narrows, an unset one lets every rule through. */
export interface RuleListFilters {
  source?: string,
  type?: FindingDefinitionKind,
  mode?: MappingRuleMode,
  status?: 'enabled' | 'disabled',
  countsAgainst?: string,
  search?: string,
}

const folded = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export const filterRules = <T extends Pick<MeasurementRule, 'name' | 'condition' | 'mode' | 'enabled' | 'controls'>>(
  rules: ReadonlyArray<T>,
  filters: RuleListFilters,
  targets: ReadonlyArray<{ id: string, parentId: string | null }>,
): Array<T> => {
  const query = folded(filters.search?.trim() ?? '');
  return rules.filter((rule) => (filters.source === undefined || ruleSourceValue(rule) === filters.source)
    && (filters.type === undefined || rule.condition.kind === filters.type)
    && (filters.mode === undefined || rule.mode === filters.mode)
    && (filters.status === undefined || (rule.enabled ? 'enabled' : 'disabled') === filters.status)
    && (filters.countsAgainst === undefined || rule.controls.some((control) => controlOfTarget(control.capabilityId, targets) === filters.countsAgainst))
    && (query === '' || folded(rule.name).includes(query) || rule.controls.some((control) => folded(control.capabilityExternalId).includes(query))));
};
