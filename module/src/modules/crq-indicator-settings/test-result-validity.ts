import type { FindingDefinitionKind } from '../supporting-assets/constants';
import { SCAN_RECENCY_DAYS } from '../controls/capability/scan-reading';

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
  days: number,
  afterDays: number,
  counts: boolean,
}

/**
 * Null unless an expectation was last tested before the tenant's validity, or before
 * `SCAN_RECENCY_DAYS` while none is set, when `isWithinValidity` keeps a result of any age: `counts`
 * tells the two apart.
 */
export const staleTest = (
  finding: { type: FindingDefinitionKind, lastEvaluatedAt: Date | null },
  validity: TestResultValidity,
  now: Date,
): StaleTest | null => {
  if (finding.type !== 'expectation' || finding.lastEvaluatedAt === null) {
    return null;
  }
  const afterDays = validity.measuredValidityDays ?? SCAN_RECENCY_DAYS;
  const ageDays = (now.getTime() - finding.lastEvaluatedAt.getTime()) / DAY_MS;
  return ageDays <= afterDays ? null : { days: Math.floor(ageDays), afterDays, counts: isWithinValidity(finding.lastEvaluatedAt, validity, now) };
};
