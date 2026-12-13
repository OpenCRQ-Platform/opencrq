import { z } from 'zod';
import { findingSourceSearchParam, findingsSearchParam, findingTypeSearchParam } from './findings-list-search';

export const UNIQUE_FINDINGS_LIST_SEARCH_DEFAULTS = { search: '', source: 'all', type: 'all' } as const;

/** No state: a unique finding groups applicable findings only. */
export const uniqueFindingsListSearchSchema = z.object({
  search: findingsSearchParam,
  source: findingSourceSearchParam,
  type: findingTypeSearchParam,
});
