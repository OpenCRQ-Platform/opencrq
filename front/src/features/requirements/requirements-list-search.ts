import { z } from 'zod';
import type { RequirementCriterion } from './requirements-utils';
import { urlSearchText } from '../../utils';
import { ANY_INTERESTED_PARTY } from '../interested-parties/interested-parties-utils';
import { REQUIREMENT_CRITERIA } from './requirements-utils';

const NO_HIDDEN_CRITERIA: Array<RequirementCriterion> = [];

export const REQUIREMENTS_LIST_SEARCH_DEFAULTS = { search: '', party: ANY_INTERESTED_PARTY, hiddenCriteria: NO_HIDDEN_CRITERIA } as const;

/** `hiddenCriteria` filters the graph view alone. */
export const requirementsListSearchSchema = z.object({
  search: urlSearchText,
  // Whether a party still exists is resolved by `resolveOptionFilter`.
  party: z.union([z.literal(ANY_INTERESTED_PARTY), z.uuid()]).catch(ANY_INTERESTED_PARTY).default(ANY_INTERESTED_PARTY),
  hiddenCriteria: z.array(z.enum(REQUIREMENT_CRITERIA)).catch([]).default([]),
});
