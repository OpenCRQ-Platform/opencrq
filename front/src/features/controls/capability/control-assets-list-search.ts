import { CONTROL_ASSET_VERDICTS } from '@app/module/client';
import { z } from 'zod';

/**
 * The verdicts, the assets whose findings count for nothing, the assets a harvest scenario leaves out
 * of its figure until someone completes them, and every protected asset, which the figure of the tab opens.
 */
export const CONTROL_ASSET_FILTERS = ['all', ...CONTROL_ASSET_VERDICTS, 'does_not_count', 'to_complete', 'protected'] as const;
export type ControlAssetFilter = (typeof CONTROL_ASSET_FILTERS)[number];

export const CONTROL_ASSETS_LIST_SEARCH_DEFAULTS = { verdict: 'all' } as const;

export const controlAssetsListSearchSchema = z.object({
  verdict: z.enum(CONTROL_ASSET_FILTERS).catch('all').default('all'),
});
