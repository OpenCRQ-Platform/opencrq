/** An inventory older than this is rebuilt; the observation streams are read on every run regardless. */
export const OPENAEV_INVENTORY_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * Whether the next run reads the whole OpenAEV inventory: never completed one, the last is older than
 * the interval, or an administrator asked for one.
 */
export const isInventoryDue = (lastInventoryAt: Date | null, inventoryRequestedAt: Date | null, now: Date): boolean =>
  inventoryRequestedAt !== null
  || lastInventoryAt === null
  || now.getTime() - lastInventoryAt.getTime() > OPENAEV_INVENTORY_INTERVAL_MS;

export const FULL_WALK_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
export const FULL_WALK_RETRY_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface FullWalkTimestamps {
  fullWalkStartedAt: Date | null,
  lastFullWalkCompletedAt: Date | null,
  lastFullWalkAttemptedAt: Date | null,
}

/** Whether a walk in progress, or the last one attempted, began too early to apply a change of `requiredSince`. */
export const isWalkOutdated = (state: FullWalkTimestamps, requiredSince: Date | null): boolean => {
  const walkedAt = state.fullWalkStartedAt ?? state.lastFullWalkAttemptedAt ?? state.lastFullWalkCompletedAt;
  return requiredSince !== null && (walkedAt === null || walkedAt < requiredSince);
};

/**
 * Whether a stream's full walk must run now. A walk in progress is always due, so a run that died
 * halfway resumes it. Otherwise it is due once the last completed walk is older than
 * `FULL_WALK_INTERVAL_MS` (or there never was one), unless one was attempted within
 * `FULL_WALK_RETRY_INTERVAL_MS`, which is what spaces out the retries of a source that is not ready.
 * `null` is a stream with no state yet.
 *
 * `requiredSince` is a change only a walk begun after it can apply: one is due at once whatever the
 * interval, in place of a walk already in progress, and retried until it completes.
 */
export const isFullWalkDue = (state: FullWalkTimestamps | null, now: Date, requiredSince: Date | null = null): boolean => {
  if (state === null) {
    return true;
  }
  if (isWalkOutdated(state, requiredSince)) {
    return true;
  }
  if (state.fullWalkStartedAt !== null) {
    return true;
  }
  const completedStale = state.lastFullWalkCompletedAt === null
    || (requiredSince !== null && state.lastFullWalkCompletedAt < requiredSince)
    || now.getTime() - state.lastFullWalkCompletedAt.getTime() > FULL_WALK_INTERVAL_MS;
  const attemptedStale = state.lastFullWalkAttemptedAt === null
    || now.getTime() - state.lastFullWalkAttemptedAt.getTime() > FULL_WALK_RETRY_INTERVAL_MS;
  return completedStale && attemptedStale;
};
