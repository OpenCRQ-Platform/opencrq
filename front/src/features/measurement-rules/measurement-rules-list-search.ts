import { z } from 'zod';

export const measurementRulesListSearchSchema = z.object({
  /** A control: the rules counting against it or one of its layers. */
  countsAgainst: z.uuid().optional().catch(undefined),
});
