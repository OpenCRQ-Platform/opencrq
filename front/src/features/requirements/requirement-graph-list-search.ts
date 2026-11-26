import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { DEPENDENCY_GRAPH_DEFAULT_DEPTH, DEPENDENCY_GRAPH_MAX_DEPTH, PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import { z } from 'zod';
import { BLAST_THRESHOLD_SEARCH_SHAPE } from '../asset-dependencies/blast-radius-threshold-search';
import { ANY_RESOURCE_TYPE, NO_RESOURCE_TYPE } from '../asset-dependencies/primary-to-primary-links-utils';

const NO_HIDDEN_STRENGTHS: Array<PrimaryToPrimaryLinkStrength> = [];
const NO_FAILING: Array<string> = [];

export const REQUIREMENT_GRAPH_LIST_SEARCH_DEFAULTS = {
  depth: DEPENDENCY_GRAPH_DEFAULT_DEPTH,
  hiddenStrengths: NO_HIDDEN_STRENGTHS,
  resourceType: ANY_RESOURCE_TYPE,
  failing: NO_FAILING,
} as const;

export const requirementGraphListSearchSchema = z.object({
  depth: z.number().int().min(1).max(DEPENDENCY_GRAPH_MAX_DEPTH).catch(DEPENDENCY_GRAPH_DEFAULT_DEPTH).default(DEPENDENCY_GRAPH_DEFAULT_DEPTH),
  hiddenStrengths: z.array(z.enum(PRIMARY_TO_PRIMARY_LINK_STRENGTHS)).catch([]).default([]),
  // Which types the links carry is resolved by `resolveOptionFilter`.
  resourceType: z.union([z.literal(ANY_RESOURCE_TYPE), z.literal(NO_RESOURCE_TYPE), z.uuid()]).catch(ANY_RESOURCE_TYPE).default(ANY_RESOURCE_TYPE),
  /** The assets whose failure the tab's blast radius shows. */
  failing: z.array(z.uuid()).catch([]).default([]),
  ...BLAST_THRESHOLD_SEARCH_SHAPE,
});
