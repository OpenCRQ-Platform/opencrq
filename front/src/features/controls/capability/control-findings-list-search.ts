import { FINDING_TYPE_VALUES } from '@app/module/client';
import { z } from 'zod';
import { DEFAULT_FINDING_LIST_STATES, findingListStatesParam } from '../../../utils';
import { findingsSearchParam } from '../../findings-home/findings-list-search';

export const CONTROL_FINDINGS_LIST_SEARCH_DEFAULTS = { search: '', state: DEFAULT_FINDING_LIST_STATES, type: 'all' } as const;

/** Shared by the two sub-tabs, so that switching keeps the filters. */
export const controlFindingsListSearchSchema = z.object({
  search: findingsSearchParam,
  /** The checked states, as `formatFindingListStates` writes them. */
  state: findingListStatesParam,
  type: z.enum([...FINDING_TYPE_VALUES, 'all']).catch('all').default('all'),
  /** The control or one of its layers, whose findings alone are listed. */
  countsAgainst: z.uuid().optional().catch(undefined),
});
