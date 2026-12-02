import { isTelemetryPage, PAGE_BATCH_MAX_OPENS_PER_PAGE, PAGE_BATCH_MAX_PAGES } from '@app/utils/telemetry-pages';

export interface PageOpens {
  page: string,
  count: number,
}

export interface PageCounter {
  add: (page: string) => void,
  /** The next batch, at most one row per page: what it holds is removed, the rest waits for the next. */
  take: () => Array<PageOpens>,
  clear: () => void,
}

/** What the browser keeps between two sends: page identifiers and counts, nothing per session or per user. */
export const createPageCounter = (): PageCounter => {
  const opens = new Map<string, number>();
  return {
    add: (page) => {
      opens.set(page, (opens.get(page) ?? 0) + 1);
    },
    take: () => {
      const batch: Array<PageOpens> = [];
      for (const [page, count] of opens) {
        if (batch.length === PAGE_BATCH_MAX_PAGES) {
          break;
        }
        const taken = Math.min(count, PAGE_BATCH_MAX_OPENS_PER_PAGE);
        batch.push({ page, count: taken });
        if (taken === count) {
          opens.delete(page);
        } else {
          opens.set(page, count - taken);
        }
      }
      return batch;
    },
    clear: () => opens.clear(),
  };
};

/** A page is named without its trailing slash: the router reports an index route with one, and a layout without. */
export const withoutTrailingSlash = (pathname: string): string => (pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname);

/** The page on screen is the deepest match, named by its route and never by its URL. */
export const pageOfMatches = (matches: ReadonlyArray<{ fullPath: string }>): string | undefined => {
  const fullPath = matches.at(-1)?.fullPath;
  const page = fullPath === undefined ? undefined : withoutTrailingSlash(fullPath);
  return page !== undefined && isTelemetryPage(page) ? page : undefined;
};
