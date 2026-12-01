const HOUR_MS = 60 * 60 * 1000;

/**
 * The dev window is deliberately NOT tighter than hours: the staging collector persists one object per
 * export per instance, and a minutes-long dev cadence floods it when many long-lived dev/CI instances export at once.
 */
export const usageExportIntervalMs = (inDev: boolean): number => (inDev ? 3 : 6) * HOUR_MS;

/**
 * Far shorter than the lease, so that the first tick after it expires goes on and a worker restarted
 * more often than the interval still sends. The first tick comes one period after the start, not at
 * it: the edition reaches a worker from the process that registers with XTM One, and an export
 * before that would report Community Edition.
 */
export const SENDER_TICK_INTERVAL_MS = 5 * 60 * 1000;

/**
 * How long past the export interval an attempt may be missing before no sender is deemed to run: one
 * tick to take the expired lease, one more for a process busy at that moment, and the export itself.
 */
export const LATE_MARGIN_MS = 3 * SENDER_TICK_INTERVAL_MS;
