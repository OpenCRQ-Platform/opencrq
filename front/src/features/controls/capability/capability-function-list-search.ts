import { TECHNIQUE_EXTERNAL_ID_PATTERN } from '@app/module/client';
import { z } from 'zod';

/** `technique` opens the drawer of one of the function's techniques, by its ATT&CK external id. */
export const capabilityFunctionListSearchSchema = z.object({
  technique: z.string().regex(TECHNIQUE_EXTERNAL_ID_PATTERN).optional().catch(undefined),
});
