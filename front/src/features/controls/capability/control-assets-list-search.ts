import { CONTROL_ASSET_VERDICTS } from '@app/module/client';
import { z } from 'zod';

/** The verdicts, and the assets a harvest scenario leaves out of its figure until someone completes them. */
export const CONTROL_ASSET_FILTERS = ['all', ...CONTROL_ASSET_VERDICTS, 'to_complete'] as const;
export type ControlAssetFilter = (typeof CONTROL_ASSET_FILTERS)[number];

export const CONTROL_ASSETS_LIST_SEARCH_DEFAULTS = { verdict: 'all' } as const;

export const controlAssetsListSearchSchema = z.object({
  verdict: z.enum(CONTROL_ASSET_FILTERS).catch('all').default('all'),
});
