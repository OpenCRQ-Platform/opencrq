import { z } from 'zod';
import { findingSourceSearchParam, findingsSearchParam, findingTagsSearchParam, findingTypeSearchParam } from './findings-list-search';

export const UNIQUE_FINDINGS_LIST_SEARCH_DEFAULTS = { search: '', source: 'all', type: 'all', tags: [] as Array<string> } as const;

/** No state: a unique finding groups applicable findings only. */
export const uniqueFindingsListSearchSchema = z.object({
  search: findingsSearchParam,
  source: findingSourceSearchParam,
  type: findingTypeSearchParam,
  tags: findingTagsSearchParam,
});
