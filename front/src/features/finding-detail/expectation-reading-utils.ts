import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type ExpectationFindingReading = NonNullable<RouterOutputs['controlValidation']['getExpectationFindingReading']>;
export type TestExpectation = ExpectationFindingReading['expectations'][number];
export type ExpectationControl = ExpectationFindingReading['controls'][number];

/**
 * The control the finding's result counts against: the first its family implements that covers the
 * technique for the expectation's function, none when no such control exists, whatever the family maps to.
 */
export const countedControlOf = <Control extends ExpectationControl>(controls: ReadonlyArray<Control>): Control | null =>
  controls.find((control) => control.effect !== 'not_covered') ?? null;

export const currentExpectationOf = (reading: ExpectationFindingReading): TestExpectation | null =>
  reading.expectations.find((expectation) => expectation.current) ?? null;
