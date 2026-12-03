import type { PrimaryToPrimaryLinkStrength, SupportToPrimaryLinkRole } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS, SUPPORT_TO_PRIMARY_LINK_ROLES } from '@app/module/client';
import { z } from 'zod';
import { urlSearchText } from '../../utils/url-search-text';
import { focusHopsSchema } from '../../components/shared/column-graph-focus-hops-utils';
import { BLAST_THRESHOLD_SEARCH_SHAPE } from './blast-radius-threshold-search';
import { GRAPH_DIRECTIONS } from './dependency-graph-utils';
import { ANY_LINK_ROLE } from './link-roles-utils';
import { ANY_RESOURCE_TYPE, NO_RESOURCE_TYPE } from './primary-to-primary-links-utils';
import { GRAPH_VIEW_SEARCH_DEFAULTS, GRAPH_VIEW_SEARCH_SHAPE } from './graph-view-search';

const NO_HIDDEN_STRENGTHS: Array<PrimaryToPrimaryLinkStrength> = [];
const NO_HIDDEN_ROLES: Array<SupportToPrimaryLinkRole> = [];
const NO_FAILING: Array<string> = [];
/** The page opens on its own asset and what it declares directly. */
const PAGE_HOPS = 1;
const ALL_REACH = 'all';

export const PRIMARY_ASSET_DEPENDENCIES_LIST_SEARCH_DEFAULTS = {
  resourceType: ANY_RESOURCE_TYPE,
  role: ANY_LINK_ROLE,
  hiddenRoles: NO_HIDDEN_ROLES,
  supportLinksSearch: '',
  primaryLinksSearch: '',
  direction: 'both',
  hops: PAGE_HOPS,
  reach: ALL_REACH,
  hiddenStrengths: NO_HIDDEN_STRENGTHS,
  failing: NO_FAILING,
  ...GRAPH_VIEW_SEARCH_DEFAULTS,
} as const;

export const primaryAssetDependenciesListSearchSchema = z.object({
  // Which types the links carry is resolved by `resolveOptionFilter`.
  resourceType: z.union([z.literal(ANY_RESOURCE_TYPE), z.literal(NO_RESOURCE_TYPE), z.uuid()]).catch(ANY_RESOURCE_TYPE).default(ANY_RESOURCE_TYPE),
  role: z.union([z.literal(ANY_LINK_ROLE), z.enum(SUPPORT_TO_PRIMARY_LINK_ROLES)]).catch(ANY_LINK_ROLE).default(ANY_LINK_ROLE),
  /** The roles the graph hides; `role` is the one an older address kept alone, and stands for every other role hidden until this is written. */
  hiddenRoles: z.array(z.enum(SUPPORT_TO_PRIMARY_LINK_ROLES)).catch([]).default([]),
  supportLinksSearch: urlSearchText,
  primaryLinksSearch: urlSearchText,
  direction: z.enum(GRAPH_DIRECTIONS).catch('both').default('both'),
  /** The links from the page's asset drawn, which also sets how far the graph is read. */
  hops: focusHopsSchema(PAGE_HOPS),
  /** The links from a failing asset the blast radius counts, set by the focus it was reached from. */
  reach: focusHopsSchema(ALL_REACH),
  /** The graph's links between primary assets. */
  hiddenStrengths: z.array(z.enum(PRIMARY_TO_PRIMARY_LINK_STRENGTHS)).catch([]).default([]),
  /** The assets whose failure the blast radius shows, primary or supporting; the page's own when none is named. */
  failing: z.array(z.uuid()).catch([]).default([]),
  /** The strengths the blast radius counts. */
  ...BLAST_THRESHOLD_SEARCH_SHAPE,
  ...GRAPH_VIEW_SEARCH_SHAPE,
});
