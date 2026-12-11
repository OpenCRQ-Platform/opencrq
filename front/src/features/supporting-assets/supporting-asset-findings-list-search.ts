import { CONTROL_EXTERNAL_ID_MAX_LENGTH, EXPECTATION_TYPE_VALUES, FINDINGS_SEARCH_MAX_LENGTH, TECHNIQUE_EXTERNAL_ID_MAX_LENGTH } from '@app/module/client';
import { z } from 'zod';
import { DEFAULT_FINDING_LIST_STATES, findingListStatesParam, urlSearchText } from '../../utils';

export const SUPPORTING_ASSET_FINDINGS_LIST_SEARCH_DEFAULTS = { search: '', state: DEFAULT_FINDING_LIST_STATES } as const;

// Held to the server's bounds, which refuse the whole query past them.
export const supportingAssetFindingsListSearchSchema = z.object({
  search: urlSearchText.transform((search) => search.slice(0, FINDINGS_SEARCH_MAX_LENGTH)),
  /** The checked states, as `formatFindingListStates` writes them. */
  state: findingListStatesParam,
  /** A technique's external id, which narrows the list to the OpenAEV results on it. */
  technique: z.string().min(1).max(TECHNIQUE_EXTERNAL_ID_MAX_LENGTH).optional().catch(undefined),
  expectation: z.enum(EXPECTATION_TYPE_VALUES).optional().catch(undefined),
  /** A control's catalogue id, which narrows the list to the findings behind its results on the asset. */
  control: z.string().min(1).max(CONTROL_EXTERNAL_ID_MAX_LENGTH).optional().catch(undefined),
});
