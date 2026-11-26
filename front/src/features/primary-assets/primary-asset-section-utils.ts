/** The pixels an arrow key moves a section's bottom edge by. */
export const RESIZE_KEY_STEP = 40;

/** A graph only grows past the height it fits the screen with, which is never under its own least height. */
export const resizedGraphGrowth = (start: number, delta: number): number => Math.max(0, Math.round(start + delta));
