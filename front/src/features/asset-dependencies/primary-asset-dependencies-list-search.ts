import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { DEPENDENCY_GRAPH_DEFAULT_DEPTH, DEPENDENCY_GRAPH_MAX_DEPTH, PRIMARY_TO_PRIMARY_LINK_STRENGTHS, SUPPORT_TO_PRIMARY_LINK_ROLES } from '@app/module/client';
import { z } from 'zod';
import { urlSearchText } from '../../utils/url-search-text';
import { BLAST_THRESHOLD_SEARCH_SHAPE } from './blast-radius-threshold-search';
import { GRAPH_DIRECTIONS } from './dependency-graph-utils';
import { ANY_LINK_ROLE } from './link-roles-utils';
import { ANY_RESOURCE_TYPE, NO_RESOURCE_TYPE } from './primary-to-primary-links-utils';

const NO_HIDDEN_STRENGTHS: Array<PrimaryToPrimaryLinkStrength> = [];
const NO_FAILING: Array<string> = [];

export const PRIMARY_ASSET_DEPENDENCIES_LIST_SEARCH_DEFAULTS = {
  resourceType: ANY_RESOURCE_TYPE,
  role: ANY_LINK_ROLE,
  supportLinksSearch: '',
  primaryLinksSearch: '',
  direction: 'both',
  depth: DEPENDENCY_GRAPH_DEFAULT_DEPTH,
  hiddenStrengths: NO_HIDDEN_STRENGTHS,
  failing: NO_FAILING,
} as const;

export const primaryAssetDependenciesListSearchSchema = z.object({
  // Which types the links carry is resolved by `resolveOptionFilter`.
  resourceType: z.union([z.literal(ANY_RESOURCE_TYPE), z.literal(NO_RESOURCE_TYPE), z.uuid()]).catch(ANY_RESOURCE_TYPE).default(ANY_RESOURCE_TYPE),
  role: z.union([z.literal(ANY_LINK_ROLE), z.enum(SUPPORT_TO_PRIMARY_LINK_ROLES)]).catch(ANY_LINK_ROLE).default(ANY_LINK_ROLE),
  supportLinksSearch: urlSearchText,
  primaryLinksSearch: urlSearchText,
  direction: z.enum(GRAPH_DIRECTIONS).catch('both').default('both'),
  depth: z.number().int().min(1).max(DEPENDENCY_GRAPH_MAX_DEPTH).catch(DEPENDENCY_GRAPH_DEFAULT_DEPTH).default(DEPENDENCY_GRAPH_DEFAULT_DEPTH),
  /** The graph's links between primary assets. */
  hiddenStrengths: z.array(z.enum(PRIMARY_TO_PRIMARY_LINK_STRENGTHS)).catch([]).default([]),
  /** The assets whose failure the blast radius shows, primary or supporting; the page's own when none is named. */
  failing: z.array(z.uuid()).catch([]).default([]),
  /** The strengths the blast radius counts. */
  ...BLAST_THRESHOLD_SEARCH_SHAPE,
});
