const paged = new WeakSet<Element>();

/**
 * Says what replaces the rows of this scroller next is another page of the same list.
 * `ScrollAwayHeaderLayout` then keeps its header folded even where that page is too short to
 * scroll, so the pager stays under the pointer.
 */
export const markRowsPageChange = (rows: Element): void => {
  paged.add(rows);
};

/** Ends it: what replaces the rows from now on (a search, a filter) is no page of that list. */
export const endRowsPageChange = (rows: Element): void => {
  paged.delete(rows);
};

export const isRowsPageChange = (rows: Element): boolean => paged.has(rows);
