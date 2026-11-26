import { DEPENDENCY_GRAPH_DEFAULT_DEPTH, DEPENDENCY_GRAPH_MAX_DEPTH } from '@app/module/client';
import { z } from 'zod';

const NO_FAILING: Array<string> = [];

export const SUPPORTING_ASSET_DEPENDENCIES_LIST_SEARCH_DEFAULTS = {
  depth: DEPENDENCY_GRAPH_DEFAULT_DEPTH,
  failing: NO_FAILING,
} as const;

export const supportingAssetDependenciesListSearchSchema = z.object({
  depth: z.number().int().min(1).max(DEPENDENCY_GRAPH_MAX_DEPTH).catch(DEPENDENCY_GRAPH_DEFAULT_DEPTH).default(DEPENDENCY_GRAPH_DEFAULT_DEPTH),
  /** The assets whose failure the blast radius shows, primary or supporting; the page's own when none is named. */
  failing: z.array(z.uuid()).catch([]).default([]),
});
