import { DEPENDENCY_GRAPH_MAX_DEPTH } from '@app/module/client';
import { z } from 'zod';
import { GRAPH_VIEW_SEARCH_DEFAULTS, GRAPH_VIEW_SEARCH_SHAPE } from '../asset-dependencies/graph-view-search';
import { hopsDepth } from '../../components/shared/column-graph-focus-hops-utils';
import { SCENARIO_DEFAULT_HOPS } from './scenario-hop-options';

const DEFAULT_DEPTH = hopsDepth(SCENARIO_DEFAULT_HOPS, DEPENDENCY_GRAPH_MAX_DEPTH);

export const RISK_SCENARIO_TARGETS_LIST_SEARCH_DEFAULTS = {
  depth: DEFAULT_DEPTH,
  ...GRAPH_VIEW_SEARCH_DEFAULTS,
} as const;

/** `depth` is the links from the scenario its focus draws (`hopsDepth`); `GRAPH_VIEW_SEARCH_SHAPE` holds the rest of its state. */
export const riskScenarioTargetsListSearchSchema = z.object({
  depth: z.number().int().min(1).max(DEPENDENCY_GRAPH_MAX_DEPTH).catch(DEFAULT_DEPTH).default(DEFAULT_DEPTH),
  ...GRAPH_VIEW_SEARCH_SHAPE,
});
