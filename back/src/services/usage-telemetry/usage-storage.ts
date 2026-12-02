import type { CounterSeriesName, DayValue } from './usage-series';

/** `failed` is a step of the export that threw, as opposed to a collector that could not be reached. */
export type ExportOutcome = 'sent' | 'unreachable' | 'failed';

export interface IncrementOptions {
  label?: string,
  by?: number,
}

export interface IncrementOptions {
  label?: string,
  by?: number,
}

export interface ExportStatus {
  outcome: ExportOutcome,
  /** ISO date of the last attempt, successful or not. */
  attemptedAt: string,
  /** ISO date of the last export that reached the collector, absent until there is one. */
  lastSuccessAt?: string,
}

/**
 * Where the counters, the sender's lease and its status live. PostgreSQL holds them today; a Redis
 * implementation is meant to sit beside it, so nothing here may assume a SQL database.
 */
export interface UsageTelemetryStorage {
  /** Adds `by` (one by default) to the series' row of the current UTC day, the row of `label` for a labelled series. */
  increment: (series: CounterSeriesName, options?: IncrementOptions) => Promise<void>,
  /**
   * The series' days among the last `days` UTC days, today included, oldest first, one entry per
   * label of a labelled series. A day without an event has no entry.
   */
  readDays: (series: string, days: number) => Promise<Array<DayValue>>,
  /** Drops the counter days older than the last `days` UTC days. */
  deleteDaysBeyond: (days: number) => Promise<void>,
  /** Takes the lease for `durationMs` and says whether it did: an unexpired lease is never taken over, and none is ever released. */
  takeLease: (durationMs: number) => Promise<boolean>,
  recordAttempt: (outcome: ExportOutcome, at: Date) => Promise<void>,
  readStatus: () => Promise<ExportStatus | undefined>,
}
