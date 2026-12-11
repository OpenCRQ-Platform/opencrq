import { PAGE_BATCH_MAX_OPENS_PER_PAGE } from '@app/utils';

/**
 * Folds a page named twice and caps what a page adds, so a batch writes at most one row per page
 * and one page cannot be inflated past the cap in a call. A signed-in user can still repeat calls:
 * the counts come from the browser, like any analytics counted there.
 */
export const boundedPageOpens = (pages: ReadonlyArray<{ page: string, count: number }>): Array<{ page: string, count: number }> => {
  const byPage = new Map<string, number>();
  for (const { page, count } of pages) {
    byPage.set(page, Math.min(PAGE_BATCH_MAX_OPENS_PER_PAGE, (byPage.get(page) ?? 0) + count));
  }
  return [...byPage].map(([page, count]) => ({ page, count }));
};
