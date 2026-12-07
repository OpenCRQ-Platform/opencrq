import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { FindingHistoryEntry } from '../supporting-assets/components/finding-history';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type UniqueTechniqueFindingReading = NonNullable<RouterOutputs['controlValidation']['getUniqueTechniqueFindingReading']>;
export type EstateExpectation = UniqueTechniqueFindingReading['expectations'][number];
export type UniqueTechniqueControl = UniqueTechniqueFindingReading['controls'][number];
export type TestExpectationResults = RouterOutputs['controlValidation']['getTestExpectationResults'][number];
export type UniqueTechniqueEvent = RouterOutputs['findingScore']['listUniqueTechniqueEvents']['items'][number];

export const currentEstateExpectationOf = (reading: UniqueTechniqueFindingReading): EstateExpectation | null =>
  reading.expectations.find((expectation) => expectation.current) ?? null;

/** An event as the finding history reads it, with the change of the same finding it followed. */
export const historyEntriesOf = (event: UniqueTechniqueEvent): { entry: FindingHistoryEntry, previous: FindingHistoryEntry | null } => ({
  entry: {
    id: event.id,
    stateChangedAt: event.stateChangedAt,
    observedAt: event.observedAt,
    state: event.state,
    reason: event.reason,
    dismissalType: event.dismissalType,
    dismissalReasonCode: event.dismissalReasonCode,
    changedByUserId: event.changedByUserId,
    changedByUserName: event.changedByUserName,
    origin: event.origin,
  },
  previous: event.previous === null
    ? null
    : {
      id: `${event.id}:previous`,
      stateChangedAt: event.previous.stateChangedAt,
      state: event.previous.state,
      reason: null,
      changedByUserId: null,
      changedByUserName: null,
      origin: event.previous.origin,
    },
});
