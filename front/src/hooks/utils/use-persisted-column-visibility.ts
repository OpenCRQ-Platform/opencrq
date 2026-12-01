import type { ColumnVisibilityState, OnChangeFn } from '@tanstack/react-table';
import { usePersistedTableStateField } from './use-persisted-table-state-field';

interface UsePersistedColumnVisibilityResult {
  columnVisibility: ColumnVisibilityState,
  setColumnVisibility: OnChangeFn<ColumnVisibilityState>,
}

const EMPTY_COLUMN_VISIBILITY: ColumnVisibilityState = {};

/**
 * Persists a table's column visibility (which columns the user hid) in the shared
 * local table state collection, keyed by `tableId` (the same key used for column
 * ordering, page size, view and sorting).
 *
 * `defaultVisibility` seeds the columns a table starts with hidden. Like `defaultSorting`, it only
 * applies until the user touches the panel: the first toggle persists the whole map and takes over.
 */
export const usePersistedColumnVisibility = (
  tableId: string,
  defaultVisibility: ColumnVisibilityState = EMPTY_COLUMN_VISIBILITY,
): UsePersistedColumnVisibilityResult => {
  const [columnVisibility, setColumnVisibility] = usePersistedTableStateField(
    tableId,
    (state) => state.columnVisibility,
    (draft, value) => {
      draft.columnVisibility = value;
    },
    defaultVisibility,
  );

  return { columnVisibility, setColumnVisibility };
};
