/** How long a change of arrangement takes to glide from the drawn positions to the settled ones. */
export const GLIDE_MS = 480;

export const easeInOutCubic = (progress: number): number =>
  (progress < 0.5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2);

export const mix = (from: number, to: number, progress: number): number => from + (to - from) * progress;

export const prefersReducedMotion = (): boolean =>
  // eslint-disable-next-line lingui/no-unlocalized-strings -- a media query, not copy
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
