import { z } from 'zod';
import type { RequirementCriterion } from '../requirements/requirements-utils';
import { DEFAULT_FOCUS_HOPS, focusHopsSchema } from '../../components/shared/column-graph-focus-hops-utils';
import { urlSearchText } from '../../utils';
import { GRAPH_VIEW_SEARCH_DEFAULTS, GRAPH_VIEW_SEARCH_SHAPE } from '../asset-dependencies/graph-view-search';
import { REQUIREMENT_CRITERIA } from '../requirements/requirements-utils';

const NO_HIDDEN_CRITERIA: Array<RequirementCriterion> = [];

export const INTERESTED_PARTIES_LIST_SEARCH_DEFAULTS = { search: '', hiddenCriteria: NO_HIDDEN_CRITERIA, hops: DEFAULT_FOCUS_HOPS, ...GRAPH_VIEW_SEARCH_DEFAULTS } as const;

/** `hiddenCriteria` filters the graph view alone, `hops` is the links a focus of it draws and `GRAPH_VIEW_SEARCH_SHAPE` holds the rest of its state. */
export const interestedPartiesListSearchSchema = z.object({
  search: urlSearchText,
  hiddenCriteria: z.array(z.enum(REQUIREMENT_CRITERIA)).catch([]).default([]),
  hops: focusHopsSchema(),
  ...GRAPH_VIEW_SEARCH_SHAPE,
});
