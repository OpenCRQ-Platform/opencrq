import { z } from 'zod';
import { TILE_VERDICTS } from './components/technique-verdict-utils';

export const supportingAssetTtpsListSearchSchema = z.object({
  verdict: z.enum(TILE_VERDICTS).optional().catch(undefined),
  /** The functions kept, comma separated; absent, every one counts. */
  function: z.string().optional().catch(undefined),
});
