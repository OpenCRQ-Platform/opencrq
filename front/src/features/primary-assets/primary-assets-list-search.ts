import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS, SECURITY_NEED_LEVELS } from '@app/module/client';
import { z } from 'zod';
import type { RequirementCriterion } from '../requirements/requirements-utils';
import type { OverallLevelId } from './primary-asset-fields-utils';
import { DEFAULT_FOCUS_HOPS, focusHopsSchema } from '../../components/shared/column-graph-focus-hops-utils';
import { urlSearchText } from '../../utils';
import { urlBoolean } from '../../utils/url-boolean';
import { BLAST_THRESHOLD_SEARCH_SHAPE } from '../asset-dependencies/blast-radius-threshold-search';
import { GRAPH_VIEW_SEARCH_DEFAULTS, GRAPH_VIEW_SEARCH_SHAPE } from '../asset-dependencies/graph-view-search';
import { ANY_RESOURCE_TYPE, NO_RESOURCE_TYPE } from '../asset-dependencies/primary-to-primary-links-utils';
import { REQUIREMENT_CRITERIA } from '../requirements/requirements-utils';
import { OVERALL_LEVEL_IDS } from './primary-asset-fields-utils';

const NO_HIDDEN_STRENGTHS: Array<PrimaryToPrimaryLinkStrength> = [];
const NO_HIDDEN_CRITERIA: Array<RequirementCriterion> = [];
const NO_FAILING: Array<string> = [];
const NO_HIDDEN_FUNCTIONS: Array<string> = [];
const NO_HIDDEN_LEVELS: Array<OverallLevelId> = [];
const NO_HIDDEN_RESOURCE_TYPES: Array<string> = [];

export const PRIMARY_ASSETS_LIST_SEARCH_DEFAULTS = {
  search: '',
  businessFunction: '',
  level: 'all',
  resourceType: ANY_RESOURCE_TYPE,
  hiddenFunctions: NO_HIDDEN_FUNCTIONS,
  hiddenLevels: NO_HIDDEN_LEVELS,
  hiddenResourceTypes: NO_HIDDEN_RESOURCE_TYPES,
  hiddenStrengths: NO_HIDDEN_STRENGTHS,
  requirements: false,
  hiddenCriteria: NO_HIDDEN_CRITERIA,
  failing: NO_FAILING,
  hops: DEFAULT_FOCUS_HOPS,
  reach: 'all',
  ...GRAPH_VIEW_SEARCH_DEFAULTS,
} as const;

/**
 * `businessFunction`, `level` and `resourceType` are the single choice older addresses carried: they
 * stand for every other option hidden until the first write of `hiddenFunctions`, `hiddenLevels` or
 * `hiddenResourceTypes`, which resets them. `hiddenFunctions` and `hiddenLevels` filter the list as
 * well as the graph. `hiddenResourceTypes`, `hiddenStrengths`, `requirements` and `hiddenCriteria` filter the graph view alone.
 * `view`, `centres`, `unfocused` and `selected` are the graph's state (`GRAPH_VIEW_SEARCH_SHAPE`).
 * `failing` is the graph's blast radius: the assets failing together, `reach` the links from each
 * the radius counts and `threshold` the strengths it counts. `hops` is the links a focus draws.
 */
export const primaryAssetsListSearchSchema = z.object({
  search: urlSearchText,
  businessFunction: urlSearchText,
  level: z.enum(['all', 'not_set', ...SECURITY_NEED_LEVELS]).catch('all').default('all'),
  // Which types the links carry is resolved by `resolveOptionFilter`.
  resourceType: z.union([z.literal(ANY_RESOURCE_TYPE), z.literal(NO_RESOURCE_TYPE), z.uuid()]).catch(ANY_RESOURCE_TYPE).default(ANY_RESOURCE_TYPE),
  hiddenFunctions: z.array(z.string()).catch([]).default([]),
  hiddenLevels: z.array(z.enum(OVERALL_LEVEL_IDS)).catch([]).default([]),
  hiddenResourceTypes: z.array(z.union([z.literal(NO_RESOURCE_TYPE), z.uuid()])).catch([]).default([]),
  hiddenStrengths: z.array(z.enum(PRIMARY_TO_PRIMARY_LINK_STRENGTHS)).catch([]).default([]),
  requirements: urlBoolean(false),
  hiddenCriteria: z.array(z.enum(REQUIREMENT_CRITERIA)).catch([]).default([]),
  failing: z.array(z.uuid()).catch([]).default([]),
  hops: focusHopsSchema(),
  reach: focusHopsSchema('all'),
  /** The asset the graph view opens centred on, sent from that asset's page. */
  focus: z.uuid().optional().catch(undefined),
  ...BLAST_THRESHOLD_SEARCH_SHAPE,
  ...GRAPH_VIEW_SEARCH_SHAPE,
});
