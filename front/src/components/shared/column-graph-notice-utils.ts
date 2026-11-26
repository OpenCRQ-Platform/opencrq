/** Past it a drawing still empty is empty for good, which keeps the notice from flashing while a graph lays out or refetches. */
export const NOTICE_DELAY_MS = 600;

/** Why a graph draws nothing: nothing to draw, every node filtered out, or every node hidden. */
export type ColumnGraphEmptyKind = 'empty' | 'filtered' | 'hidden';

interface EmptyKindInput {
  /** Nodes the caller gave. */
  givenCount: number,
  /** Nodes left once the ones the reader hid are taken out. */
  drawnCount: number,
  /** Drawn nodes a filter fades. */
  fadedCount: number,
  /** Filters of the toolbar that are not on their default. */
  activeFilters: number,
}

/** `null` when the drawing holds something the reader can read. */
export const emptyKindOf = ({ givenCount, drawnCount, fadedCount, activeFilters }: EmptyKindInput): ColumnGraphEmptyKind | null => {
  if (drawnCount === 0) {
    if (givenCount > 0) {
      return 'hidden';
    }
    return activeFilters > 0 ? 'filtered' : 'empty';
  }
  return fadedCount >= drawnCount && activeFilters > 0 ? 'filtered' : null;
};
