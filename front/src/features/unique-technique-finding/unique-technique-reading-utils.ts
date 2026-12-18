import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type UniqueTechniqueFindingReading = NonNullable<RouterOutputs['controlValidation']['getUniqueTechniqueFindingReading']>;
export type EstateAttack = UniqueTechniqueFindingReading['attacks'][number];
export type UniqueTechniqueControl = UniqueTechniqueFindingReading['controls'][number];
export type UniqueTechniqueEvent = RouterOutputs['findingScore']['listUniqueTechniqueEvents']['items'][number];

export const currentEstateAttackOf = (reading: UniqueTechniqueFindingReading): EstateAttack | null =>
  reading.attacks.find((attack) => attack.current) ?? null;
