import { z } from 'zod';
import type { RequirementCriterion } from './requirements-utils';
import { DEFAULT_FOCUS_HOPS, focusHopsSchema } from '../../components/shared/column-graph-focus-hops-utils';
import { urlSearchText } from '../../utils';
import { GRAPH_VIEW_SEARCH_DEFAULTS, GRAPH_VIEW_SEARCH_SHAPE } from '../asset-dependencies/graph-view-search';
import { ANY_INTERESTED_PARTY } from '../interested-parties/interested-parties-utils';
import { REQUIREMENT_CRITERIA } from './requirements-utils';

const NO_HIDDEN_CRITERIA: Array<RequirementCriterion> = [];

export const REQUIREMENTS_LIST_SEARCH_DEFAULTS = { search: '', party: ANY_INTERESTED_PARTY, hiddenCriteria: NO_HIDDEN_CRITERIA, hops: DEFAULT_FOCUS_HOPS, ...GRAPH_VIEW_SEARCH_DEFAULTS } as const;

/** `hiddenCriteria` filters the graph view alone, `hops` is the links a focus of it draws and `GRAPH_VIEW_SEARCH_SHAPE` holds the rest of its state. */
export const requirementsListSearchSchema = z.object({
  search: urlSearchText,
  // Whether a party still exists is resolved by `resolveOptionFilter`.
  party: z.union([z.literal(ANY_INTERESTED_PARTY), z.uuid()]).catch(ANY_INTERESTED_PARTY).default(ANY_INTERESTED_PARTY),
  hiddenCriteria: z.array(z.enum(REQUIREMENT_CRITERIA)).catch([]).default([]),
  hops: focusHopsSchema(),
  ...GRAPH_VIEW_SEARCH_SHAPE,
});
