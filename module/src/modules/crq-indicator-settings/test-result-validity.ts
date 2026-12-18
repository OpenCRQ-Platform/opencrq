import type { FindingDefinitionKind, FindingListState } from '../supporting-assets/constants';
import { SCAN_RECENCY_DAYS } from '../controls/capability/scan-reading';
import { isTestFindingKind, STANDING_TEST_LIST_STATES } from '../supporting-assets/constants';

const DAY_MS = 86_400_000;

/** The tenant's validity of a test result, in days; null keeps a result of any age. */
export interface TestResultValidity {
  measuredValidityDays: number | null,
}

/** The earliest moment a result still counts at `now`, the bound `isWithinValidity` keeps; null when none expires. */
export const validityStart = (validity: TestResultValidity, now: Date): Date | null =>
  (validity.measuredValidityDays === null ? null : new Date(now.getTime() - validity.measuredValidityDays * DAY_MS));

/** Whether a result established at `measuredAt` still counts as a measurement at `now`. */
export const isWithinValidity = (measuredAt: Date, validity: TestResultValidity, now: Date): boolean =>
  validity.measuredValidityDays === null || (now.getTime() - measuredAt.getTime()) / DAY_MS <= validity.measuredValidityDays;

export interface StaleTest {
  since: Date,
  days: number,
  afterDays: number,
  counts: boolean,
}

/**
 * Null unless a test still standing (`STANDING_TEST_LIST_STATES`), the findings the engine counts, was last tested
 * before the tenant's validity, or before `SCAN_RECENCY_DAYS` while none is set, when
 * `isWithinValidity` keeps a result of any age: `counts` tells the two apart. A finding never tested
 * is aged from its first sighting, as the engine reads it.
 */
export const staleTest = (
  finding: { type: FindingDefinitionKind, listState: FindingListState, lastEvaluatedAt: Date | null, firstSeenAt: Date },
  validity: TestResultValidity,
  now: Date,
): StaleTest | null => {
  if (!isTestFindingKind(finding.type) || !(STANDING_TEST_LIST_STATES as ReadonlyArray<FindingListState>).includes(finding.listState)) {
    return null;
  }
  const since = finding.lastEvaluatedAt ?? finding.firstSeenAt;
  const afterDays = validity.measuredValidityDays ?? SCAN_RECENCY_DAYS;
  const ageDays = (now.getTime() - since.getTime()) / DAY_MS;
  return ageDays <= afterDays ? null : { since, days: Math.floor(ageDays), afterDays, counts: isWithinValidity(since, validity, now) };
};
