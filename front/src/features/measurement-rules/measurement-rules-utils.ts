import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { CatalogueEdgeFunction, ExpectationFunction, FindingDefinitionKind, MappingRuleMode, MappingRuleTextMatch } from '@app/module/client';
import type { inferRouterOutputs } from '@trpc/server';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type MeasurementRule = RouterOutputs['measurementRules']['listMeasurementRules'][number];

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
  source: string,
  subSource: string,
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

export interface MeasurementRulePrefill {
  kind: FindingDefinitionKind,
  code: string,
}

export const emptyControlDraft = (): MeasurementRuleControlDraft => ({ capabilityId: null, measures: false, reachPercent: null, techniques: [] });

export const draftOf = (rule: MeasurementRule | null, prefill?: MeasurementRulePrefill): MeasurementRuleDraft => ({
  name: rule?.name ?? '',
  enabled: rule?.enabled ?? true,
  source: rule?.condition.source ?? '',
  subSource: rule?.condition.subSource ?? '',
  kind: rule === null ? prefill?.kind ?? null : rule.condition.kind,
  codeMatch: rule?.condition.code?.match ?? 'exact',
  code: rule?.condition.code?.value ?? prefill?.code ?? '',
  nameMatch: rule?.condition.name?.match ?? 'exact',
  nameValue: rule?.condition.name?.value ?? '',
  testsFamily: rule?.condition.testsFamily ?? null,
  testsFunction: rule?.condition.testsFunction ?? null,
  mode: rule?.mode ?? 'add',
  controls: rule === null
    ? [emptyControlDraft()]
    : rule.controls.map((control) => ({
      capabilityId: control.capabilityId,
      measures: control.measures,
      reachPercent: control.reach === null ? null : Math.round(control.reach * 100),
      techniques: control.techniques.map(({ techniqueExternalId, function: fn }) => ({ techniqueExternalId, function: fn })),
    })),
});

const textOrNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

type ConditionDraft = Pick<MeasurementRuleDraft, 'source' | 'subSource' | 'kind' | 'codeMatch' | 'code' | 'nameMatch' | 'nameValue' | 'testsFamily' | 'testsFunction'>;

/** The condition a draft sends: a blank value holds no condition, and only an expectation tests a defence. */
export const conditionOfDraft = (draft: ConditionDraft) => {
  const testable = draft.kind === null || draft.kind === 'expectation';
  const code = textOrNull(draft.code);
  const name = textOrNull(draft.nameValue);
  return {
    source: textOrNull(draft.source),
    subSource: textOrNull(draft.subSource),
    kind: draft.kind,
    code: code === null ? null : { match: draft.codeMatch, value: code },
    name: name === null ? null : { match: draft.nameMatch, value: name },
    testsFamily: testable ? draft.testsFamily : null,
    testsFunction: testable ? draft.testsFunction : null,
  };
};

export const hasCondition = (condition: ReturnType<typeof conditionOfDraft>): boolean =>
  Object.values(condition).some((value) => value !== null);

/** A regular expression reads between slashes, so it never passes for an exact value. */
const textSummary = (text: { match: MappingRuleTextMatch, value: string }): string => (text.match === 'regex' ? `/${text.value}/` : text.value);

export const conditionSummaries = (
  condition: MeasurementRule['condition'],
  labels: { kind: (kind: FindingDefinitionKind) => string, testsFunction: (fn: ExpectationFunction) => string },
): Array<string> => [
  ...(condition.source === null ? [] : [condition.source]),
  ...(condition.subSource === null ? [] : [condition.subSource]),
  ...(condition.kind === null ? [] : [labels.kind(condition.kind)]),
  ...(condition.code === null ? [] : [textSummary(condition.code)]),
  ...(condition.name === null ? [] : [textSummary(condition.name)]),
  ...(condition.testsFamily === null ? [] : [condition.testsFamily]),
  ...(condition.testsFunction === null ? [] : [labels.testsFunction(condition.testsFunction)]),
];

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
