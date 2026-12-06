const DAY_MS = 86_400_000;

/** The tenant's validity of a test result, in days; null keeps a result of any age. */
export interface TestResultValidity {
  measuredValidityDays: number | null,
}

/** Whether a result established at `measuredAt` still counts as a measurement at `now`. */
export const isWithinValidity = (measuredAt: Date, validity: TestResultValidity, now: Date): boolean =>
  validity.measuredValidityDays === null || (now.getTime() - measuredAt.getTime()) / DAY_MS <= validity.measuredValidityDays;
