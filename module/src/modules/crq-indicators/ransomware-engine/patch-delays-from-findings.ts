import type { RansomwarePatchDelays } from './types';

const DAY_MS = 86_400_000;

/** Fixes older than this say nothing about how the tenant patches today. */
export const PATCH_DELAY_FIX_WINDOW_DAYS = 365;

/**
 * A connector-reported finding on a critical CVE: `state` is its stored state, and `closedAt` the date
 * it entered `dismissed`, set only for a finding the connector stopped reporting.
 */
export type CriticalCveRemediationRow = {
  readonly startedAt: Date,
  readonly state: 'applicable' | 'dismissed',
  readonly closedAt: Date | null,
};

const wholeDays = (from: Date, to: Date): number => Math.max(0, Math.round((to.getTime() - from.getTime()) / DAY_MS));

/**
 * Whole days keep the run's input fingerprint stable within a day. Undefined when nothing was
 * observed, so a tenant with no connector data keeps the inputs it had.
 */
export const patchDelaysFromFindings = (rows: ReadonlyArray<CriticalCveRemediationRow>, now: Date): RansomwarePatchDelays | undefined => {
  const fixWindowStart = now.getTime() - PATCH_DELAY_FIX_WINDOW_DAYS * DAY_MS;
  const closedDays: Array<number> = [];
  const openAgesDays: Array<number> = [];
  for (const row of rows) {
    if (row.state === 'applicable') {
      openAgesDays.push(wholeDays(row.startedAt, now));
    } else if (row.closedAt !== null && row.closedAt.getTime() >= fixWindowStart) {
      closedDays.push(wholeDays(row.startedAt, row.closedAt));
    }
  }
  return closedDays.length === 0 && openAgesDays.length === 0 ? undefined : { closedDays, openAgesDays };
};
