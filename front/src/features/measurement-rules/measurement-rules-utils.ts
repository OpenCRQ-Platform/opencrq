import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { CatalogueEdgeFunction, DependencyRuleNamePatternKind, MeasurementRuleType, MisconfigurationCheck, MisconfigurationDefectKind, MisconfigurationKind } from '@app/module/client';
import type { inferRouterOutputs } from '@trpc/server';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type MeasurementRule = RouterOutputs['measurementRules']['listMeasurementRules'][number];
export type MeasurementRuleOptions = RouterOutputs['measurementRules']['getMeasurementRuleOptions'];
export type MeasurementRuleTarget = MeasurementRuleOptions['targets']['openaevScenario'][number];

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

/** The editor's draft of a rule, every field of both types held so that switching type loses nothing. */
export interface MeasurementRuleDraft {
  name: string,
  type: MeasurementRuleType,
  capabilityId: string | null,
  enabled: boolean,
  namePattern: string,
  namePatternKind: DependencyRuleNamePatternKind,
  tag: string | null,
  injectorType: string | null,
  check: MisconfigurationCheck,
  kind: MisconfigurationDefectKind | null,
  techniques: Array<RuleTechnique>,
}

export const draftOf = (rule: MeasurementRule | null): MeasurementRuleDraft => ({
  name: rule?.name ?? '',
  type: rule?.type ?? 'openaev_scenario',
  capabilityId: rule?.capabilityId ?? null,
  enabled: rule?.enabled ?? true,
  namePattern: rule?.namePattern ?? '',
  namePatternKind: rule?.namePatternKind ?? 'glob',
  tag: rule?.tag ?? null,
  injectorType: rule?.injectorType ?? null,
  check: rule?.misconfigurationCheck ?? 'tls-pqc',
  kind: rule?.misconfigurationKind ?? null,
  techniques: (rule?.techniques ?? []).map(({ techniqueExternalId, function: fn }) => ({ techniqueExternalId, function: fn })),
});

/** The scenario conditions as the API takes them: an empty pattern is no pattern, and then has no kind. */
export const toScenarioConditions = (draft: Pick<MeasurementRuleDraft, 'namePattern' | 'namePatternKind' | 'tag' | 'injectorType'>) => {
  const namePattern = draft.namePattern.trim();
  return {
    namePattern: namePattern === '' ? null : namePattern,
    namePatternKind: namePattern === '' ? null : draft.namePatternKind,
    tag: draft.tag,
    injectorType: draft.injectorType,
  };
};

/** A scenario rule with no condition would attach every scenario: the API refuses it, the editor says so first. */
export const hasScenarioCondition = (draft: Pick<MeasurementRuleDraft, 'namePattern' | 'namePatternKind' | 'tag' | 'injectorType'>): boolean => {
  const conditions = toScenarioConditions(draft);
  return [conditions.namePattern, conditions.tag, conditions.injectorType].some((value) => value !== null);
};

export const targetsFor = (options: MeasurementRuleOptions | undefined, type: MeasurementRuleType): Array<MeasurementRuleTarget> => {
  if (options === undefined) {
    return [];
  }
  return type === 'openaev_scenario' ? options.targets.openaevScenario : options.targets.misconfiguration;
};

export interface MeasurementRuleConditionLabels {
  glob: (pattern: string) => string,
  regex: (pattern: string) => string,
  tag: (name: string) => string,
  injector: (injectorType: string) => string,
  misconfiguration: (check: MisconfigurationCheck, kind: MisconfigurationKind) => string,
}

/** One short line per condition a rule carries, in the order the editor shows them. */
export const conditionSummaries = (rule: MeasurementRule, labels: MeasurementRuleConditionLabels): Array<string> => {
  if (rule.type === 'misconfiguration') {
    return rule.misconfigurationCheck === null || rule.misconfigurationKind === null
      ? []
      : [labels.misconfiguration(rule.misconfigurationCheck, rule.misconfigurationKind)];
  }
  return [
    ...(rule.namePattern === null ? [] : [rule.namePatternKind === 'regex' ? labels.regex(rule.namePattern) : labels.glob(rule.namePattern)]),
    ...(rule.tag === null ? [] : [labels.tag(rule.tag)]),
    ...(rule.injectorType === null ? [] : [labels.injector(rule.injectorType)]),
  ];
};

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
