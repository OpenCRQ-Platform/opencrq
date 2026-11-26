/** The shortest a section's list is dragged to: the toolbar and a few rows. */
export const LEAST_LIST_HEIGHT = 240;

/** The pixels an arrow key moves a section's bottom edge by. */
export const RESIZE_KEY_STEP = 40;

/** The list's height once its bottom edge moved `delta` pixels down from `start`. */
export const resizedListHeight = (start: number, delta: number): number => Math.max(LEAST_LIST_HEIGHT, Math.round(start + delta));

/** A graph only grows past the height it fits the screen with, which is never under its own least height. */
export const resizedGraphGrowth = (start: number, delta: number): number => Math.max(0, Math.round(start + delta));
