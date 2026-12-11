import type { AssetCategory } from '../supporting-assets/constants';
import { UNCLASSIFIED_ASSET_CATEGORY } from '../supporting-assets/constants';

export const TECHNIQUE_VERDICTS = ['out_of_category', 'held', 'exposed', 'open_untested', 'not_held', 'not_assessed'] as const;

export type TechniqueVerdict = (typeof TECHNIQUE_VERDICTS)[number];

/** How many runs held out of how many ran. */
export interface VerdictTestTally {
  held: number,
  total: number,
}

export interface TechniqueReadings {
  inCategory: boolean,
  /** A finding, or a person's susceptibility, gives the technique a score on this asset. */
  vulnerable: boolean,
  /** A misconfiguration the function filter keeps opens the technique on this asset. */
  misconfigured: boolean,
  prevention: VerdictTestTally | null,
  detection: VerdictTestTally | null,
}

export const isFullyHeld = (tally: VerdictTestTally | null): boolean => tally !== null && tally.total > 0 && tally.held === tally.total;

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

/**
 * An unclassified asset lists no category technique yet carries them all, and a finding scores only
 * a carried technique.
 */
export const isCarriedByCategory = (
  categoryId: AssetCategory,
  categoryTechniqueIds: ReadonlySet<string>,
  techniqueId: string,
  isScored: boolean,
): boolean => categoryId === UNCLASSIFIED_ASSET_CATEGORY || isScored || categoryTechniqueIds.has(techniqueId);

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

/**
 * A technique cell the reader's markings hide: the verdict it gives the technique, and the one the
 * technique's row shows without it, null when the tab lists no row for it.
 */
export interface HiddenTechniqueVerdict {
  verdict: TechniqueVerdict,
  shownAs: TechniqueVerdict | null,
}

/**
 * The techniques an asset's TTP tab lists: carried by its category, opened or scored by a finding, or
 * tested. A test names its technique by id alone, so only one ATT&CK's matrix still lists is named.
 */
export const listedTechniqueIds = (reads: {
  carriedIds: Iterable<string>,
  findingTechniqueIds: Iterable<string>,
  testedIds: Iterable<string>,
  matrixIds: ReadonlySet<string>,
}): Set<string> => new Set([
  ...reads.carriedIds,
  ...reads.findingTechniqueIds,
  ...[...reads.testedIds].filter((id) => reads.matrixIds.has(id)),
]);

/**
 * The verdicts of the cells a reader cannot see, read as the tab reads a cell: scored, so carried,
 * and listed without its score when `listedIds` (`listedTechniqueIds`) holds it.
 */
export const hiddenTechniqueVerdicts = (
  hiddenTechniqueIds: ReadonlyArray<string>,
  context: {
    categoryId: AssetCategory,
    carriedIds: ReadonlySet<string>,
    listedIds: ReadonlySet<string>,
    testsOf: (techniqueId: string) => Pick<TechniqueReadings, 'prevention' | 'detection'>,
  },
): Array<HiddenTechniqueVerdict> => hiddenTechniqueIds.map((id) => {
  // A misconfiguration's opening is not read here: a hidden cell is a finding's, and its row reads none.
  const tests = { ...context.testsOf(id), misconfigured: false };
  return {
    verdict: techniqueVerdict({ inCategory: true, vulnerable: true, ...tests }),
    shownAs: context.listedIds.has(id)
      ? techniqueVerdict({ inCategory: isCarriedByCategory(context.categoryId, context.carriedIds, id, false), vulnerable: false, ...tests })
      : null,
  };
});
