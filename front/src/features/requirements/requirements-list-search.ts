import { z } from 'zod';
import type { RequirementCriterion } from './requirements-utils';
import { DEFAULT_FOCUS_HOPS, focusHopsSchema } from '../../components/shared/column-graph-focus-hops-utils';
import { urlSearchText } from '../../utils';
import { REQUIREMENT_CRITERIA } from './requirements-utils';

const NO_HIDDEN_CRITERIA: Array<RequirementCriterion> = [];

export const REQUIREMENTS_LIST_SEARCH_DEFAULTS = { search: '', hiddenCriteria: NO_HIDDEN_CRITERIA, hops: DEFAULT_FOCUS_HOPS } as const;

/** `hiddenCriteria` filters the graph view alone, and `hops` is the links a focus of it draws. */
export const requirementsListSearchSchema = z.object({
  search: urlSearchText,
  hiddenCriteria: z.array(z.enum(REQUIREMENT_CRITERIA)).catch([]).default([]),
  hops: focusHopsSchema(),
});
