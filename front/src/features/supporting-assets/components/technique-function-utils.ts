import type { CatalogueEdgeFunction, FindingDefinitionKind, MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { CATALOGUE_EDGE_FUNCTIONS } from '@app/module/client';
import type { TechniqueTests } from './technique-tests-utils';

/**
 * One applicable finding of the asset opening a technique through one function of its rule's
 * control or layer: a misconfiguration, or an expectation whose check failed.
 */
export interface TechniqueMisconfiguration {
  evidenceId: string,
  check: MisconfigurationCheck | null,
  kind: MisconfigurationKind | null,
  findingName: string,
  findingKind: Extract<FindingDefinitionKind, 'misconfiguration' | 'expectation'>,
  port: number | null,
  function: CatalogueEdgeFunction,
  sources: ReadonlyArray<string>,
}

const isTechniqueFunction = (value: string): value is CatalogueEdgeFunction =>
  CATALOGUE_EDGE_FUNCTIONS.some((fn) => fn === value);

/** The functions a `function` param keeps, in the menu's order; every one when it names none. */
export const parseTechniqueFunctions = (value: string | undefined): Array<CatalogueEdgeFunction> => {
  const named = new Set((value ?? '').split(',').map((token) => token.trim()).filter(isTechniqueFunction));
  const kept = CATALOGUE_EDGE_FUNCTIONS.filter((fn) => named.has(fn));
  return kept.length === 0 ? [...CATALOGUE_EDGE_FUNCTIONS] : kept;
};

/** The param for the functions kept, none when every one is: the default leaves the address bare. */
export const techniqueFunctionsParam = (kept: ReadonlyArray<CatalogueEdgeFunction>): string | undefined =>
  (CATALOGUE_EDGE_FUNCTIONS.every((fn) => kept.includes(fn)) ? undefined : CATALOGUE_EDGE_FUNCTIONS.filter((fn) => kept.includes(fn)).join(','));

/** Unchecking the last function kept leaves it kept: a filter keeping none would count nothing at all. */
export const toggleTechniqueFunction = (kept: ReadonlyArray<CatalogueEdgeFunction>, fn: CatalogueEdgeFunction): Array<CatalogueEdgeFunction> => {
  const next = kept.includes(fn) ? kept.filter((candidate) => candidate !== fn) : [...kept, fn];
  return next.length === 0 ? [...kept] : CATALOGUE_EDGE_FUNCTIONS.filter((candidate) => next.includes(candidate));
};

/** A prevention test counts only while Prevent is kept, a detection test only while Detect is. */
export const countedTests = (tests: TechniqueTests, kept: ReadonlyArray<CatalogueEdgeFunction>): TechniqueTests => ({
  prevention: kept.includes('prevent') ? tests.prevention : null,
  detection: kept.includes('detect') ? tests.detection : null,
});

export const countedMisconfigurations = (
  misconfigurations: ReadonlyArray<TechniqueMisconfiguration>,
  kept: ReadonlyArray<CatalogueEdgeFunction>,
): Array<TechniqueMisconfiguration> => misconfigurations.filter((misconfiguration) => kept.includes(misconfiguration.function));

export const ofFindingKind = (
  misconfigurations: ReadonlyArray<TechniqueMisconfiguration>,
  findingKind: TechniqueMisconfiguration['findingKind'],
): Array<TechniqueMisconfiguration> => misconfigurations.filter((misconfiguration) => misconfiguration.findingKind === findingKind);

/** How many findings open the technique, a finding opening it through two functions counted once. */
export const openingFindingCount = (misconfigurations: ReadonlyArray<TechniqueMisconfiguration>): number =>
  new Set(misconfigurations.map((misconfiguration) => misconfiguration.evidenceId)).size;

export const misconfigurationsByTechnique = (
  rows: ReadonlyArray<TechniqueMisconfiguration & { mitreTechniqueId: string }>,
): Map<string, Array<TechniqueMisconfiguration>> => {
  const byTechnique = new Map<string, Array<TechniqueMisconfiguration>>();
  for (const { mitreTechniqueId, ...misconfiguration } of rows) {
    byTechnique.set(mitreTechniqueId, [...byTechnique.get(mitreTechniqueId) ?? [], misconfiguration]);
  }
  return byTechnique;
};
