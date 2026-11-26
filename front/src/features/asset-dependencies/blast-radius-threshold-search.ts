import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import { z } from 'zod';

/**
 * The strengths a blast radius counts, spread into the search schema of each route that shows one.
 * No default: an absent param is not "none kept", it leaves the choice to the default of the blast radius.
 */
export const BLAST_THRESHOLD_SEARCH_SHAPE = {
  threshold: z.array(z.enum(PRIMARY_TO_PRIMARY_LINK_STRENGTHS)).optional().catch(undefined),
};

export const blastThresholdSearchSchema = z.object(BLAST_THRESHOLD_SEARCH_SHAPE);
