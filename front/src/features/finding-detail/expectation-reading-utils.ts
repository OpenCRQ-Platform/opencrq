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

/**
 * The finding's own result, the latest of its scenarios' when they all agree; none when they
 * disagree, since one result alone would contradict the state the others gave it.
 */
export const ownResultOf = (reading: ExpectationFindingReading): { result: TestExpectation['result'] } | null => {
  const results = reading.expectations.flatMap((expectation) => (expectation.current && expectation.result !== null ? [expectation.result] : []));
  if (new Set(results.map((result) => result.verdict)).size > 1) {
    return null;
  }
  const measuredAt = (result: NonNullable<TestExpectation['result']>): number => (result.measuredAt === null ? 0 : new Date(result.measuredAt).getTime());
  return { result: results.toSorted((a, b) => measuredAt(b) - measuredAt(a)).at(0) ?? null };
};
