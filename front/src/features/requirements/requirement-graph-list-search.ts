import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import { z } from 'zod';
import { focusHopsSchema } from '../../components/shared/column-graph-focus-hops-utils';
import { BLAST_THRESHOLD_SEARCH_SHAPE } from '../asset-dependencies/blast-radius-threshold-search';
import { ANY_RESOURCE_TYPE, NO_RESOURCE_TYPE } from '../asset-dependencies/primary-to-primary-links-utils';
import { GRAPH_VIEW_SEARCH_DEFAULTS, GRAPH_VIEW_SEARCH_SHAPE } from '../asset-dependencies/graph-view-search';

const NO_HIDDEN_STRENGTHS: Array<PrimaryToPrimaryLinkStrength> = [];
const NO_FAILING: Array<string> = [];
/** The requirement, the assets it covers, and one link past them. */
const PAGE_HOPS = 2;
const ALL_REACH = 'all';

export const REQUIREMENT_GRAPH_LIST_SEARCH_DEFAULTS = {
  hops: PAGE_HOPS,
  reach: ALL_REACH,
  hiddenStrengths: NO_HIDDEN_STRENGTHS,
  resourceType: ANY_RESOURCE_TYPE,
  failing: NO_FAILING,
  ...GRAPH_VIEW_SEARCH_DEFAULTS,
} as const;

export const requirementGraphListSearchSchema = z.object({
  /** The links from the requirement drawn: its assets are the first, which also sets how far the graph is read. */
  hops: focusHopsSchema(PAGE_HOPS),
  /** The links the blast radius counts, set by the focus it was reached from. */
  reach: focusHopsSchema(ALL_REACH),
  hiddenStrengths: z.array(z.enum(PRIMARY_TO_PRIMARY_LINK_STRENGTHS)).catch([]).default([]),
  // Which types the links carry is resolved by `resolveOptionFilter`.
  resourceType: z.union([z.literal(ANY_RESOURCE_TYPE), z.literal(NO_RESOURCE_TYPE), z.uuid()]).catch(ANY_RESOURCE_TYPE).default(ANY_RESOURCE_TYPE),
  /** The assets whose failure the tab's blast radius shows. */
  failing: z.array(z.uuid()).catch([]).default([]),
  ...BLAST_THRESHOLD_SEARCH_SHAPE,
  ...GRAPH_VIEW_SEARCH_SHAPE,
});
