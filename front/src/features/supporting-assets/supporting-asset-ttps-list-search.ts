import { z } from 'zod';
import { TILE_VERDICTS } from './components/technique-verdict-utils';

export const supportingAssetTtpsListSearchSchema = z.object({
  verdict: z.enum(TILE_VERDICTS).optional().catch(undefined),
});
