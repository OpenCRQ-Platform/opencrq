export interface TimelineProgressInput {
  historyStartAt: Date | null,
  backfillTargetAt: Date | null,
  currentEventAt: Date | null,
  reachedLiveTailAt: Date | null,
}

/**
 * Percentage between `historyStartAt` and `backfillTargetAt` (both fixed once set, see
 * `updateCursor`), at `currentEventAt`: a monotonic high-water mark, so this can only ever grow.
 * 100 once the backfill has replayed everything that existed when it started, or once the live tail
 * is reached, which OpenCTI can report while the last event it sent is days older than
 * `backfillTargetAt`. Null when any endpoint isn't known yet (nothing persisted so far).
 */
export const computeTimelineProgressPercent = ({
  historyStartAt, backfillTargetAt, currentEventAt, reachedLiveTailAt,
}: TimelineProgressInput): number | null => {
  if (!historyStartAt || !backfillTargetAt || !currentEventAt) {
    return null;
  }
  const totalMs = backfillTargetAt.getTime() - historyStartAt.getTime();
  if (totalMs <= 0 || reachedLiveTailAt) {
    return 100;
  }
  const doneMs = currentEventAt.getTime() - historyStartAt.getTime();
  return Math.min(100, Math.max(0, Math.round((doneMs / totalMs) * 100)));
};
