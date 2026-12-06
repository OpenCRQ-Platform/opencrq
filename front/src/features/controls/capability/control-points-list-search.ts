import { z } from 'zod';

/** `point` opens the drawer of one control point row, a scenario and the control or layer it measures. */
export const controlPointsSearchSchema = z.object({
  point: z.string().max(80).optional().catch(undefined),
});
