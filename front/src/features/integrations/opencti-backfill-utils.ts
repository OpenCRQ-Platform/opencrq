const BACKFILL_REFETCH_MS = 15_000;

/** Polls while the import runs; the live tail is a permanent latch, so once reached there is nothing left to watch. */
export const backfillRefetchInterval = (query: { state: { data: { isCatchingUp: boolean } | undefined } }): number | false => (
  query.state.data?.isCatchingUp === false ? false : BACKFILL_REFETCH_MS
);
