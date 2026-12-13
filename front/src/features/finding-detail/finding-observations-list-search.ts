import { z } from 'zod';
import { OBSERVATION_CHIPS } from './observations-utils';

export const findingObservationsListSearchSchema = z.object({
  filter: z.enum(OBSERVATION_CHIPS).optional().catch(undefined),
});
