import { CONTROL_RESULTS } from '@app/module/client';
import { z } from 'zod';

export const supportingAssetProtectedByListSearchSchema = z.object({
  result: z.enum(CONTROL_RESULTS).optional().catch(undefined),
  /** A connector's source slug. */
  source: z.string().min(1).max(64).optional().catch(undefined),
});
