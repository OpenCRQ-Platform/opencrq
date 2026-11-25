import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS, SECURITY_NEED_LEVELS } from '@app/module/client';
import { z } from 'zod';
import type { RequirementCriterion } from '../requirements/requirements-utils';
import { urlSearchText } from '../../utils';
import { urlBoolean } from '../../utils/url-boolean';
import { BLAST_THRESHOLD_SEARCH_SHAPE } from '../asset-dependencies/blast-radius-threshold-search';
import { ANY_RESOURCE_TYPE, NO_RESOURCE_TYPE } from '../asset-dependencies/primary-to-primary-links-utils';
import { REQUIREMENT_CRITERIA } from '../requirements/requirements-utils';

const NO_HIDDEN_STRENGTHS: Array<PrimaryToPrimaryLinkStrength> = [];
const NO_HIDDEN_CRITERIA: Array<RequirementCriterion> = [];
const NO_FAILING: Array<string> = [];

export const PRIMARY_ASSETS_LIST_SEARCH_DEFAULTS = {
  search: '',
  businessFunction: '',
  level: 'all',
  resourceType: ANY_RESOURCE_TYPE,
  hiddenStrengths: NO_HIDDEN_STRENGTHS,
  requirements: false,
  hiddenCriteria: NO_HIDDEN_CRITERIA,
  failing: NO_FAILING,
} as const;

/**
 * `resourceType`, `hiddenStrengths`, `requirements` and `hiddenCriteria` filter the graph view alone.
 * `failing` is the graph's blast radius: the asset it is centred on, then those failing with it, and
 * `threshold` the strengths that radius counts.
 */
export const primaryAssetsListSearchSchema = z.object({
  search: urlSearchText,
  businessFunction: urlSearchText,
  level: z.enum(['all', 'not_set', ...SECURITY_NEED_LEVELS]).catch('all').default('all'),
  // Which types the links carry is resolved by `resolveOptionFilter`.
  resourceType: z.union([z.literal(ANY_RESOURCE_TYPE), z.literal(NO_RESOURCE_TYPE), z.uuid()]).catch(ANY_RESOURCE_TYPE).default(ANY_RESOURCE_TYPE),
  hiddenStrengths: z.array(z.enum(PRIMARY_TO_PRIMARY_LINK_STRENGTHS)).catch([]).default([]),
  requirements: urlBoolean(false),
  hiddenCriteria: z.array(z.enum(REQUIREMENT_CRITERIA)).catch([]).default([]),
  failing: z.array(z.uuid()).catch([]).default([]),
  ...BLAST_THRESHOLD_SEARCH_SHAPE,
});
