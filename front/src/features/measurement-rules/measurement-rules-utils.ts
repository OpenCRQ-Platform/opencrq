import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { CatalogueEdgeFunction, ExpectationFunction, FindingDefinitionKind } from '@app/module/client';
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

export interface MeasurementRuleDraft {
  name: string,
  capabilityId: string | null,
  enabled: boolean,
  kind: FindingDefinitionKind,
  namespace: string,
  codePattern: string,
  testsFamily: string | null,
  testsFunction: ExpectationFunction | null,
  measures: boolean,
  /** The share of the asset a pass speaks for, in percent, while `measures`. */
  reachPercent: number | null,
  techniques: Array<RuleTechnique>,
}

/** What a new rule starts from: a definition's namespace and identifier when its page asked for one. */
export interface MeasurementRulePrefill {
  kind: FindingDefinitionKind,
  namespace: string,
  codePattern: string,
}

export const draftOf = (rule: MeasurementRule | null, prefill?: MeasurementRulePrefill): MeasurementRuleDraft => ({
  name: rule?.name ?? '',
  capabilityId: rule?.capabilityId ?? null,
  enabled: rule?.enabled ?? true,
  kind: rule?.definitionKind ?? prefill?.kind ?? 'expectation',
  namespace: rule?.namespace ?? prefill?.namespace ?? 'tls-pqc',
  codePattern: rule?.codePattern ?? prefill?.codePattern ?? '',
  testsFamily: rule?.testsFamily ?? null,
  testsFunction: rule?.testsFunction ?? null,
  measures: rule?.measures ?? false,
  reachPercent: rule?.reach === null || rule?.reach === undefined ? null : Math.round(rule.reach * 100),
  techniques: (rule?.techniques ?? []).map(({ techniqueExternalId, function: fn }) => ({ techniqueExternalId, function: fn })),
});

/** The condition a draft sends: only an expectation tests a defence or measures, and an empty pattern targets every identifier. */
export const conditionOfDraft = (draft: Pick<MeasurementRuleDraft, 'kind' | 'namespace' | 'codePattern' | 'testsFamily' | 'testsFunction'>) => {
  const expectation = draft.kind === 'expectation';
  return {
    kind: draft.kind,
    namespace: draft.namespace,
    codePattern: draft.codePattern.trim() === '' ? null : draft.codePattern.trim(),
    testsFamily: expectation ? draft.testsFamily : null,
    testsFunction: expectation ? draft.testsFunction : null,
  };
};

/** The rule's conditions, one short value each, in the order the drawer asks them. */
export const conditionSummaries = (
  rule: Pick<MeasurementRule, 'definitionKind' | 'namespace' | 'codePattern' | 'testsFamily' | 'testsFunction'>,
  labels: { kind: (kind: FindingDefinitionKind) => string, testsFunction: (fn: ExpectationFunction) => string },
): Array<string> => [
  `${rule.namespace} · ${labels.kind(rule.definitionKind)}`,
  ...(rule.codePattern === null ? [] : [rule.codePattern]),
  ...(rule.testsFamily === null ? [] : [rule.testsFamily]),
  ...(rule.testsFunction === null ? [] : [labels.testsFunction(rule.testsFunction)]),
];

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
