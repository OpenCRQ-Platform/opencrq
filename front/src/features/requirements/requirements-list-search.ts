import { z } from 'zod';
import type { RequirementCriterion } from './requirements-utils';
import { urlSearchText } from '../../utils';
import { REQUIREMENT_CRITERIA } from './requirements-utils';

const NO_HIDDEN_CRITERIA: Array<RequirementCriterion> = [];

export const REQUIREMENTS_LIST_SEARCH_DEFAULTS = { search: '', hiddenCriteria: NO_HIDDEN_CRITERIA } as const;

/** `hiddenCriteria` filters the graph view alone. */
export const requirementsListSearchSchema = z.object({
  search: urlSearchText,
  hiddenCriteria: z.array(z.enum(REQUIREMENT_CRITERIA)).catch([]).default([]),
});
