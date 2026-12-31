/** How far ahead of ours a sender's clock may run before the date it sends is one that cannot be. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

/**
 * A sighting date an XTM One push carries, or null when it lies in the future: nobody saw the asset
 * then, and one such date must not refuse the assets pushed with it. A date ahead by no more than a
 * clock skew reads as `now`.
 */
export const pushedSighting = (date: Date | null | undefined, now: Date): Date | null => {
  if (!date || date.getTime() > now.getTime() + CLOCK_SKEW_MS) {
    return null;
  }
  return date > now ? now : date;
};
