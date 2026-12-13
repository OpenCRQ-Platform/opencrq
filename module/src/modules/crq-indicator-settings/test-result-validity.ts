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

/** An expectation whose last test is older than the validity: how old in days, past how many, and whether it still counts. */
export interface StaleTest {
  days: number,
  afterDays: number,
  counts: boolean,
}

/**
 * Null on anything but an expectation last tested before the tenant's validity, or before
 * `SCAN_RECENCY_DAYS` while none is set: such a result still counts, `isWithinValidity` keeping a
 * result of any age then, so `counts` is what tells the two apart.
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
