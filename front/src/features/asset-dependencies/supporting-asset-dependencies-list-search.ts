import { DEPENDENCY_GRAPH_DEFAULT_DEPTH, DEPENDENCY_GRAPH_MAX_DEPTH } from '@app/module/client';
import { z } from 'zod';

export const SUPPORTING_ASSET_DEPENDENCIES_LIST_SEARCH_DEFAULTS = {
  depth: DEPENDENCY_GRAPH_DEFAULT_DEPTH,
} as const;

export const supportingAssetDependenciesListSearchSchema = z.object({
  depth: z.number().int().min(1).max(DEPENDENCY_GRAPH_MAX_DEPTH).catch(DEPENDENCY_GRAPH_DEFAULT_DEPTH).default(DEPENDENCY_GRAPH_DEFAULT_DEPTH),
});
