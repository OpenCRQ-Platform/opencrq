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

/** Why a technique is relevant on the asset: its category carries it, or a proven door opens it there. */
export type TechniquePertinence = 'category' | 'vulnerability' | 'misconfiguration' | 'failed_expectation';

/**
 * An unclassified asset lists no category technique yet carries them all. A technique a finding
 * scores, a misconfiguration or a failed expectation opens is relevant on that asset whatever its
 * category. `misconfigured` holds for either opener; `failedExpectationOnly` says no misconfiguration
 * is among them.
 */
export const techniquePertinence = (
  categoryId: AssetCategory,
  categoryTechniqueIds: ReadonlySet<string>,
  techniqueId: string,
  opened: { vulnerable: boolean, misconfigured: boolean, failedExpectationOnly?: boolean },
): TechniquePertinence | null => {
  if (categoryId === UNCLASSIFIED_ASSET_CATEGORY || categoryTechniqueIds.has(techniqueId)) {
    return 'category';
  }
  if (opened.vulnerable) {
    return 'vulnerability';
  }
  if (!opened.misconfigured) {
    return null;
  }
  return opened.failedExpectationOnly === true ? 'failed_expectation' : 'misconfiguration';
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
 * The verdicts of the techniques a reader cannot see read in full: a cell a hidden finding scores, or
 * a technique only a hidden misconfiguration opens. Each comes with the verdict its row reads without
 * them, null when the tab lists no row for it, read as a visible row reads.
 */
export const hiddenTechniqueVerdicts = (
  hidden: { scoredIds: ReadonlyArray<string>, misconfiguredIds: ReadonlySet<string> },
  context: {
    categoryId: AssetCategory,
    carriedIds: ReadonlySet<string>,
    listedIds: ReadonlySet<string>,
    testsOf: (techniqueId: string) => Pick<TechniqueReadings, 'prevention' | 'detection'>,
    /** The techniques the misconfigurations the reader sees open. */
    misconfiguredIds: ReadonlySet<string>,
  },
): Array<HiddenTechniqueVerdict> => {
  const scored = new Set(hidden.scoredIds);
  const opened = [...hidden.misconfiguredIds].filter((id) => !scored.has(id) && !context.misconfiguredIds.has(id));
  return [...scored, ...opened].map((id) => {
    const tests = context.testsOf(id);
    const shownMisconfigured = context.misconfiguredIds.has(id);
    const pertinence = techniquePertinence(context.categoryId, context.carriedIds, id, { vulnerable: false, misconfigured: shownMisconfigured });
    return {
      verdict: techniqueVerdict({ inCategory: true, vulnerable: scored.has(id), misconfigured: shownMisconfigured || hidden.misconfiguredIds.has(id), ...tests }),
      shownAs: context.listedIds.has(id)
        ? techniqueVerdict({ inCategory: pertinence !== null, vulnerable: false, misconfigured: shownMisconfigured, ...tests })
        : null,
    };
  });
};
