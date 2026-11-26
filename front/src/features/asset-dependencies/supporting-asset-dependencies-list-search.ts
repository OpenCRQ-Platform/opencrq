import { z } from 'zod';
import { focusHopsSchema } from '../../components/shared/column-graph-focus-hops-utils';
import { GRAPH_VIEW_SEARCH_DEFAULTS, GRAPH_VIEW_SEARCH_SHAPE } from './graph-view-search';

const NO_FAILING: Array<string> = [];
/** The page opens on its own asset and what it declares directly. */
const PAGE_HOPS = 1;
const ALL_REACH = 'all';

export const SUPPORTING_ASSET_DEPENDENCIES_LIST_SEARCH_DEFAULTS = {
  hops: PAGE_HOPS,
  reach: ALL_REACH,
  failing: NO_FAILING,
  ...GRAPH_VIEW_SEARCH_DEFAULTS,
} as const;

export const supportingAssetDependenciesListSearchSchema = z.object({
  /** The links from the page's asset drawn, which also sets how far the graph is read. */
  hops: focusHopsSchema(PAGE_HOPS),
  /** The links from a failing asset the blast radius counts, set by the focus it was reached from. */
  reach: focusHopsSchema(ALL_REACH),
  /** The assets whose failure the blast radius shows, primary or supporting; the page's own when none is named. */
  failing: z.array(z.uuid()).catch([]).default([]),
  ...GRAPH_VIEW_SEARCH_SHAPE,
});
