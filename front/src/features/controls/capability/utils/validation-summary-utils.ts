import { plural } from '@lingui/core/macro';
import { MISSED_SHARE_THRESHOLD } from '@app/module/client';
import type { ValidationCell } from '../types/validation';
import { daysSince, formatDate, formatFractionAsPercent } from '../../../../utils';

export { MISSED_SHARE_THRESHOLD };

export type PostureTone = 'positive' | 'warning' | 'destructive';

export const resolvePostureTone = (missedShare: number): PostureTone => {
  if (missedShare <= 0) {
    return 'positive';
  }
  return missedShare >= MISSED_SHARE_THRESHOLD ? 'destructive' : 'warning';
};

export interface ProvenPosture {
  /** Techniques a simulation has run at least once on, the proof coverage's numerator. */
  tested: number,
  /** OpenAEV tests on those techniques: the success rate's unit. */
  tests: number,
  heldTests: number,
  missed: number,
  /** `heldTests / tests`, and zero when nothing was tested: read it against `tests`, never alone. */
  successRate: number,
  missedShare: number,
  tone: PostureTone,
  /** Techniques the catalogue credits the control with, tenant removals excluded. */
  credited: number,
  coverageRate: number,
  /** Latest measurement across the counted expectations; null when none carried a date. */
  latestProofAt: Date | null,
}

const share = (part: number, whole: number): number => (whole === 0 ? 0 : part / whole);

const latestOf = (cells: ReadonlyArray<ValidationCell>): Date | null =>
  cells.reduce<Date | null>((latest, cell) => {
    if (cell.latestProofAt === null) {
      return latest;
    }
    const at = new Date(cell.latestProofAt);
    return latest === null || at.getTime() > latest.getTime() ? at : latest;
  }, null);

/** Share of the scenarios that held on one expectation. Scenarios vote, not assets. */
export const cellSuccessRate = (cell: Pick<ValidationCell, 'validatedVotes' | 'totalVotes'>): number =>
  share(cell.validatedVotes, cell.totalVotes);

/**
 * What the simulations proved, as a rate over the tests they ran and a coverage over the techniques
 * the catalogue credits.
 *
 * Both figures are needed and neither survives alone: a rate says whether the control held where
 * anyone looked, the coverage says how little of it was looked at. The coverage counts techniques,
 * the grain the credited count uses, and the rate counts tests, the grain of OpenAEV's result per
 * technique.
 *
 * A result with `tests` at zero carries no measurement: its rate is zero by convention and no
 * surface may render it as a verdict.
 */
export const summariseProvenPosture = (
  cells: ReadonlyArray<ValidationCell>,
  credited: number,
): ProvenPosture => {
  const tested = cells.length;
  const tests = cells.reduce((sum, cell) => sum + cell.tests, 0);
  const heldTests = cells.reduce((sum, cell) => sum + cell.heldTests, 0);
  const missedShare = share(tests - heldTests, tests);

  return {
    tested,
    tests,
    heldTests,
    missed: tests - heldTests,
    successRate: share(heldTests, tests),
    missedShare,
    tone: resolvePostureTone(missedShare),
    credited,
    coverageRate: share(tested, credited),
    latestProofAt: latestOf(cells),
  };
};

/** Age of the most recent proof, dated; null when no counted result carried a date. */
export const describeProofFreshness = (latestProofAt: string | Date | null): string | null => {
  const days = daysSince(latestProofAt);
  if (days === null || latestProofAt === null) {
    return null;
  }
  const on = formatDate(latestProofAt);
  return plural(days, {
    // ICU exact match, not the `zero` category: English has no zero plural form, so `zero` never
    // fires and a same-day proof would read "0 days ago".
    0: `Last proof today, ${on}`,
    one: `Last proof # day ago, ${on}`,
    other: `Last proof # days ago, ${on}`,
  });
};

/**
 * A rate as a whole percent in the application language, which never rounds to a figure that
 * contradicts what it measures.
 *
 * Proof coverage runs at a fraction of a percent by construction, so `0%` would sit beside a tested
 * count that proves it wrong; a success rate over five hundred tests rounds the other way, so
 * `100%` would sit under an amber meter. Both boundaries read as an inequality instead.
 */
export const formatBoundedRate = (rate: number): string => {
  if (rate > 0 && rate < 0.01) {
    return `<${formatFractionAsPercent(0.01, 0)}`;
  }
  if (rate > 0.99 && rate < 1) {
    return `>${formatFractionAsPercent(0.99, 0)}`;
  }
  return formatFractionAsPercent(rate, 0);
};

/** Symbols only, so it carries no translatable text and no ordering to get wrong. */
export const formatRateReadout = (rate: number, part: number, whole: number): string =>
  `${formatBoundedRate(rate)} (${part} / ${whole})`;

export const formatTestRateReadout = (rate: number, heldTests: number, tests: number): string => {
  const bounded = formatBoundedRate(rate);
  return plural(tests, { one: `${bounded} (${heldTests} / # test)`, other: `${bounded} (${heldTests} / # tests)` });
};
