import { CONTROL_EXTERNAL_ID_MAX_LENGTH, CONTROL_FILTER_MAX_CONTROLS } from '@app/module/client';
import { z } from 'zod';
import { DEFAULT_FINDING_LIST_STATES, findingListStatesParam } from '../../utils';
import { controlFilterIds } from '../supporting-assets/supporting-asset-findings-list-search';

export const MISCONFIGURATION_OPERATOR_FILTERS = ['all', 'tenant', 'third-party'] as const;

export type MisconfigurationOperatorFilter = (typeof MISCONFIGURATION_OPERATOR_FILTERS)[number];

export const UNIQUE_MISCONFIGURATION_ASSETS_LIST_SEARCH_DEFAULTS = { state: DEFAULT_FINDING_LIST_STATES, operatedBy: 'all' } as const;

export const uniqueMisconfigurationAssetsListSearchSchema = z.object({
  /** The list states of each asset's worst finding, as `formatFindingListStates` writes them. */
  state: findingListStatesParam,
  operatedBy: z.enum(MISCONFIGURATION_OPERATOR_FILTERS).catch('all').default('all'),
  /** Controls' catalogue ids, comma-separated: the assets of the families they protect alone. */
  protectedBy: z.string().refine((value) => {
    const ids = controlFilterIds(value);
    return ids.length > 0 && ids.length <= CONTROL_FILTER_MAX_CONTROLS && ids.every((id) => id.length <= CONTROL_EXTERNAL_ID_MAX_LENGTH);
  }).optional().catch(undefined),
});
