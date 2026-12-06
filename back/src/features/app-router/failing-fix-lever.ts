import { z } from 'zod';

export const FailingFixLeverSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('amount'), failingAssets: z.number().int(), mean: z.number(), p10: z.number().nullable(), p90: z.number().nullable() }),
  z.object({ state: z.literal('zero'), failingAssets: z.number().int() }),
  z.object({ state: z.literal('none-failing') }),
  z.object({ state: z.literal('no-ale') }),
  z.object({ state: z.literal('not-computed') }),
]);
