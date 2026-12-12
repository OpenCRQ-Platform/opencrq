import { CONTROL_EXTERNAL_ID_MAX_LENGTH, CONTROL_FILTER_MAX_CONTROLS } from '@app/module/client';
import { z } from 'zod';
import { EVIDENCE_STATE_FILTERS } from '../../utils/evidence-state-utils';
import { controlFilterIds } from '../supporting-assets/supporting-asset-findings-list-search';

/** Every state, and the assets every port of which passed the check. */
export const MISCONFIGURATION_ASSET_STATE_FILTERS = [...EVIDENCE_STATE_FILTERS, 'passed'] as const;

export type MisconfigurationAssetStateFilter = (typeof MISCONFIGURATION_ASSET_STATE_FILTERS)[number];

export const MISCONFIGURATION_OPERATOR_FILTERS = ['all', 'tenant', 'third-party'] as const;

export type MisconfigurationOperatorFilter = (typeof MISCONFIGURATION_OPERATOR_FILTERS)[number];

export const UNIQUE_MISCONFIGURATION_ASSETS_LIST_SEARCH_DEFAULTS = { state: 'applicable', operatedBy: 'all' } as const;

export const uniqueMisconfigurationAssetsListSearchSchema = z.object({
  state: z.enum(MISCONFIGURATION_ASSET_STATE_FILTERS).catch('applicable').default('applicable'),
  operatedBy: z.enum(MISCONFIGURATION_OPERATOR_FILTERS).catch('all').default('all'),
  /** Controls' catalogue ids, comma-separated: the assets of the families they protect alone. */
  protectedBy: z.string().refine((value) => {
    const ids = controlFilterIds(value);
    return ids.length > 0 && ids.length <= CONTROL_FILTER_MAX_CONTROLS && ids.every((id) => id.length <= CONTROL_EXTERNAL_ID_MAX_LENGTH);
  }).optional().catch(undefined),
});
