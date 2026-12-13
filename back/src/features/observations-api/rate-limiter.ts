/**
 * A token bucket per key, held in this process's memory: exact on one instance, and each instance
 * keeps its own, so behind several the limit multiplies by their count.
 */
export const createRateLimiter = ({ capacity, windowMs, now = Date.now }: { capacity: number, windowMs: number, now?: () => number }) => {
  const refillPerMs = capacity / windowMs;
  const buckets = new Map<string, { tokens: number, at: number }>();
  return {
    /** Takes one call for `key`: 0 when it may go ahead, else the milliseconds until the next one may. */
    take: (key: string): number => {
      const at = now();
      const held = buckets.get(key);
      const tokens = held === undefined ? capacity : Math.min(capacity, held.tokens + (at - held.at) * refillPerMs);
      if (tokens < 1) {
        buckets.set(key, { tokens, at });
        return Math.ceil((1 - tokens) / refillPerMs);
      }
      buckets.set(key, { tokens: tokens - 1, at });
      return 0;
    },
  };
};

export type RateLimiter = ReturnType<typeof createRateLimiter>;
