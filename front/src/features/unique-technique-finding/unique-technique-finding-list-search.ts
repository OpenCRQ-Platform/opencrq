import { z } from 'zod';
import { DEFAULT_FINDING_LIST_STATES, findingListStatesParam } from '../../utils/finding-list-state-utils';

export const UNIQUE_TECHNIQUE_FINDING_ASSETS_LIST_SEARCH_DEFAULTS = { state: DEFAULT_FINDING_LIST_STATES } as const;

export const uniqueTechniqueFindingAssetsListSearchSchema = z.object({
  /** The checked states, as `formatFindingListStates` writes them. */
  state: findingListStatesParam,
});
