export interface WarningThrottleOptions {
  now?: () => number,
  intervalMs?: number,
  maxTrackedAddresses?: number,
}

const WARNING_INTERVAL_MS = 5 * 60_000;
// The address comes from a header the client chooses: without a cap, varying it would grow the map without bound.
const MAX_TRACKED_ADDRESSES = 1_000;

/**
 * Returns `claim(address)`, true at most once per address every `intervalMs`. Once
 * `maxTrackedAddresses` are tracked, a new address first evicts those past their interval, and is
 * refused while none is: an address warned recently is never forgotten, so a client cycling
 * addresses cannot re-arm its warning.
 */
export const createWarningThrottle = ({
  now = Date.now, intervalMs = WARNING_INTERVAL_MS, maxTrackedAddresses = MAX_TRACKED_ADDRESSES,
}: WarningThrottleOptions = {}): (address: string) => boolean => {
  const lastWarnedAt = new Map<string, number>();
  return (address) => {
    const at = now();
    const previous = lastWarnedAt.get(address);
    if (previous !== undefined && at - previous < intervalMs) {
      return false;
    }
    if (previous === undefined && lastWarnedAt.size >= maxTrackedAddresses) {
      lastWarnedAt.forEach((warnedAt, key) => {
        if (at - warnedAt >= intervalMs) {
          lastWarnedAt.delete(key);
        }
      });
      if (lastWarnedAt.size >= maxTrackedAddresses) {
        return false;
      }
    }
    lastWarnedAt.set(address, at);
    return true;
  };
};
