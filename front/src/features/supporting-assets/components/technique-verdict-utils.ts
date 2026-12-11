import type { AssetCategory } from '@app/module/client';
import { UNCLASSIFIED_ASSET_CATEGORY } from '@app/module/client';
import type { TestTally } from './technique-tests-utils';

export type TechniqueVerdict = 'out_of_category' | 'held' | 'exposed' | 'open_untested' | 'not_held' | 'not_assessed';

export interface TechniqueReadings {
  inCategory: boolean,
  /** A finding, or a person's susceptibility, gives the technique a score on this asset. */
  vulnerable: boolean,
  /** A misconfiguration the function filter keeps opens the technique on this asset. */
  misconfigured: boolean,
  prevention: TestTally | null,
  detection: TestTally | null,
}

/** Worst first: the order the list sorts on and the legend reads in. */
export const VERDICT_ORDER: ReadonlyArray<TechniqueVerdict> = ['exposed', 'open_untested', 'not_held', 'held', 'not_assessed', 'out_of_category'];

export const TILE_VERDICTS = ['exposed', 'open_untested', 'not_held', 'held', 'not_assessed'] as const satisfies ReadonlyArray<TechniqueVerdict>;

export type TileVerdict = (typeof TILE_VERDICTS)[number];

export const isFullyHeld = (tally: TestTally | null): boolean => tally !== null && tally.total > 0 && tally.held === tally.total;

export const isTested = ({ prevention, detection }: Pick<TechniqueReadings, 'prevention' | 'detection'>): boolean =>
  prevention !== null || detection !== null;

/** The first matching rule wins. */
export const techniqueVerdict = (readings: TechniqueReadings): TechniqueVerdict => {
  if (!readings.inCategory) {
    return 'out_of_category';
  }
  const tested = isTested(readings);
  if (tested && (isFullyHeld(readings.prevention) || isFullyHeld(readings.detection))) {
    return 'held';
  }
  if (readings.vulnerable || readings.misconfigured) {
    return tested ? 'exposed' : 'open_untested';
  }
  return tested ? 'not_held' : 'not_assessed';
};

export const verdictRank = (verdict: TechniqueVerdict): number => VERDICT_ORDER.indexOf(verdict);

export const countVerdicts = (verdicts: Iterable<TechniqueVerdict>): Record<TechniqueVerdict, number> => {
  const counts: Record<TechniqueVerdict, number> = { exposed: 0, open_untested: 0, not_held: 0, held: 0, not_assessed: 0, out_of_category: 0 };
  for (const verdict of verdicts) {
    counts[verdict] += 1;
  }
  return counts;
};

/** Why a technique is relevant on the asset: its category carries it, or a proven door opens it there. */
export type TechniquePertinence = 'category' | 'vulnerability' | 'misconfiguration';

/**
 * An unclassified asset lists no category technique yet carries them all. A technique a finding
 * scores or a misconfiguration opens is relevant on that asset whatever its category.
 */
export const techniquePertinence = (
  categoryId: AssetCategory,
  categoryTechniqueIds: ReadonlySet<string>,
  techniqueId: string,
  opened: { vulnerable: boolean, misconfigured: boolean },
): TechniquePertinence | null => {
  if (categoryId === UNCLASSIFIED_ASSET_CATEGORY || categoryTechniqueIds.has(techniqueId)) {
    return 'category';
  }
  if (opened.vulnerable) {
    return 'vulnerability';
  }
  return opened.misconfigured ? 'misconfiguration' : null;
};

/** A sub-technique the category carries also carries its parent, as the applicability the backend resolves reads it. */
export const withCarriedParents = (
  categoryTechniqueIds: ReadonlySet<string>,
  techniques: ReadonlyArray<{ id: string, parentTechniqueId: string | null }>,
): Set<string> => new Set([
  ...categoryTechniqueIds,
  ...techniques.flatMap(({ id, parentTechniqueId }) => (parentTechniqueId !== null && categoryTechniqueIds.has(id) ? [parentTechniqueId] : [])),
]);

export type TestStatus = 'held' | 'partial' | 'not_held';

export const testStatus = ({ held, total }: TestTally): TestStatus => {
  if (total > 0 && held === total) {
    return 'held';
  }
  return held === 0 ? 'not_held' : 'partial';
};
