import { ASSET_CATEGORY_VALUES } from '@app/module/client';
import { z } from 'zod';
import { urlSearchText } from '../../utils';

export const SUPPORTING_ASSETS_LIST_SEARCH_DEFAULTS = { search: '', source: 'all', findingSource: 'all', category: 'all', categoryMode: 'only', group: 'all' } as const;

export const supportingAssetsListSearchSchema = z.object({
  search: urlSearchText,
  // Source names are tenant data: shape-checked only, `resolveOptionFilter` drops one the tenant lacks.
  source: z.string().min(1).max(64).regex(/^[a-z0-9_.-]+$/).catch('all').default('all'),
  findingSource: z.string().min(1).max(64).regex(/^[a-z0-9_.-]+$/).catch('all').default('all'),
  // The eleven categories are a fixed enumeration on both sides, so this needs no option
  // resolution: a category a tenant happens to hold none of is still a category.
  category: z.enum([...ASSET_CATEGORY_VALUES, 'all']).catch('all').default('all'),
  categoryMode: z.enum(['only', 'except']).catch('only').default('only'),
  // A group is tenant data like a source: the id is only shape-checked here, and
  // `resolveOptionFilter` drops one the tenant no longer has once the groups are loaded.
  group: z.union([z.uuid(), z.literal('all')]).catch('all').default('all'),
});
