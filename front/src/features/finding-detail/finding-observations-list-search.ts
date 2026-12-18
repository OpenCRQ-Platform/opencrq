import { z } from 'zod';
import { OBSERVATION_CHIPS } from './observations-utils';

export const findingObservationsListSearchSchema = z.object({
  filter: z.enum(OBSERVATION_CHIPS).optional().catch(undefined),
  /** Opens the drawer of one of the finding's observations, which has no page of its own. */
  observation: z.uuid().optional().catch(undefined),
});
