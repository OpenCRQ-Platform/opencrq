import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type UniqueTechniqueFindingReading = NonNullable<RouterOutputs['controlValidation']['getUniqueTechniqueFindingReading']>;
export type EstateExpectation = UniqueTechniqueFindingReading['expectations'][number];
export type UniqueTechniqueControl = UniqueTechniqueFindingReading['controls'][number];
export type UniqueTechniqueEvent = RouterOutputs['findingScore']['listUniqueTechniqueEvents']['items'][number];

export const currentEstateExpectationOf = (reading: UniqueTechniqueFindingReading): EstateExpectation | null =>
  reading.expectations.find((expectation) => expectation.current) ?? null;
