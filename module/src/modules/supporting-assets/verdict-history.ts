import type { MisconfigurationCheck, MisconfigurationKind } from './constants';
import { findingIsTest } from './observation-status';

interface DatedVerdict {
  evaluatedAt?: Date | null,
  /** Null for a test that ran and could not tell. */
  isExposed: boolean | null,
}

// The worst result first: a failure, then a test that could not tell, then a pass.
const severity = (isExposed: boolean | null): number => {
  if (isExposed === null) {
    return 1;
  }
  return isExposed ? 2 : 0;
};

// A null timestamp never wins over an actual one: an unknown observation time is the least
// informative, not "now".
const isMoreRecent = (a: Date | null | undefined, b: Date | null | undefined): boolean => {
  if (!a) {
    return false;
  }
  if (!b) {
    return true;
  }
  return a.getTime() > b.getTime();
};

/**
 * Whether observation `a` of a source, sent after `b`, replaces it: a later one does, and so does
 * one of the same instant unless its result is less severe, since one test of a run that exposes the
 * finding is enough. The source upsert applies the same rule.
 */
export const supersedes = (a: DatedVerdict, b: DatedVerdict): boolean => isMoreRecent(a.evaluatedAt, b.evaluatedAt)
  || ((a.evaluatedAt?.getTime() ?? null) === (b.evaluatedAt?.getTime() ?? null) && severity(a.isExposed) >= severity(b.isExposed));

export interface ObservedVerdict {
  evaluatedAt: Date,
  isExposed: boolean | null,
  mitreTechniqueId: string | null,
  misconfigurationCheck?: MisconfigurationCheck | null,
  misconfigurationKind?: MisconfigurationKind | null,
  checkName?: string | null,
}

/**
 * The observations of one source that its verdict log records, against the verdict it holds: its
 * first verdict, each that differs from the one before it, and on a test or any finding of a check
 * every later run, which is its occurrence. A replay of the run held, and an observation older than it, record nothing.
 */
export const loggedVerdicts = <T extends ObservedVerdict>(rows: ReadonlyArray<T>, held: { isExposed: boolean | null, evaluatedAt: Date | null } | undefined): Array<T> => {
  const observedAt = (row: T) => row.evaluatedAt.getTime();
  // Ordered so the observation `supersedes` keeps comes last among those of one instant.
  const sorted = rows.toSorted((a, b) => observedAt(a) - observedAt(b) || severity(a.isExposed) - severity(b.isExposed));
  const lastOfEachInstant = sorted.filter((row, index) => {
    const next = sorted[index + 1];
    return next === undefined || observedAt(next) !== observedAt(row);
  });
  let standing = held;
  const logged: Array<T> = [];
  for (const row of lastOfEachInstant) {
    if (standing && !supersedes(row, standing)) {
      continue;
    }
    const recordsEveryRun = (row.misconfigurationCheck ?? null) !== null || findingIsTest(row);
    const isNewRun = recordsEveryRun && (standing === undefined || isMoreRecent(row.evaluatedAt, standing.evaluatedAt));
    if (standing?.isExposed !== row.isExposed || isNewRun) {
      logged.push(row);
    }
    standing = { isExposed: row.isExposed, evaluatedAt: row.evaluatedAt };
  }
  return logged;
};
