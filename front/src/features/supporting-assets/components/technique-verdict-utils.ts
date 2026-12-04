import type { HiddenTechniqueVerdict, TechniqueVerdict } from '@app/module/client';
import type { TestTally } from './technique-tests-utils';

/** Worst first: the order the list sorts on and the legend reads in. */
export const VERDICT_ORDER: ReadonlyArray<TechniqueVerdict> = ['exposed', 'open_untested', 'not_held', 'held', 'not_assessed', 'out_of_category'];

export const TILE_VERDICTS = ['exposed', 'open_untested', 'not_held', 'held', 'not_assessed'] as const satisfies ReadonlyArray<TechniqueVerdict>;

export type TileVerdict = (typeof TILE_VERDICTS)[number];

export const verdictRank = (verdict: TechniqueVerdict): number => VERDICT_ORDER.indexOf(verdict);

export const countVerdicts = (verdicts: Iterable<TechniqueVerdict>): Record<TechniqueVerdict, number> => {
  const counts: Record<TechniqueVerdict, number> = { exposed: 0, open_untested: 0, not_held: 0, held: 0, not_assessed: 0, out_of_category: 0 };
  for (const verdict of verdicts) {
    counts[verdict] += 1;
  }
  return counts;
};

/**
 * The counts of a reader cleared for every cell: a cell the reader's markings hide counts under its
 * own verdict, in place of the one its row shows the reader.
 */
export const countWithHidden = (
  shownCounts: Record<TechniqueVerdict, number>,
  hidden: ReadonlyArray<HiddenTechniqueVerdict>,
): { counts: Record<TechniqueVerdict, number>, hiddenCounts: Record<TechniqueVerdict, number> } => {
  const hiddenCounts = countVerdicts(hidden.map(({ verdict }) => verdict));
  const replaced = countVerdicts(hidden.flatMap(({ shownAs }) => (shownAs === null ? [] : [shownAs])));
  const counts = { ...shownCounts };
  for (const verdict of VERDICT_ORDER) {
    counts[verdict] += hiddenCounts[verdict] - replaced[verdict];
  }
  return { counts, hiddenCounts };
};

export type TestStatus = 'held' | 'partial' | 'not_held';

export const testStatus = ({ held, total }: TestTally): TestStatus => {
  if (total > 0 && held === total) {
    return 'held';
  }
  return held === 0 ? 'not_held' : 'partial';
};
