import { z } from 'zod';

/** `layer` opens the drawer of one of the control's layers, which has no page of its own. */
export const capabilityOverviewSearchSchema = z.object({
  layer: z.uuid().optional().catch(undefined),
});
