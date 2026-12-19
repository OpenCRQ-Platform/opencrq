import type { ObservationStatus } from '@app/module/client';
import { byObservationReading, isClosedObservation } from './observations-utils';

export const OBSERVERS_SHOWN_MAX = 5;

interface Observer {
  status: ObservationStatus,
  result: 'fail' | 'warning' | 'pass' | null,
  observedAt: string | Date,
}

/**
 * The most telling observations first (open before closed, failed before passed, newest first), cut
 * to `OBSERVERS_SHOWN_MAX`. The closed ones sort last, so a cut that reaches them only drops the greyed lines.
 */
export const observersOf = <T extends Observer>(observations: ReadonlyArray<T>): { shown: Array<T>, hiddenCount: number, hiddenClosedCount: number } => {
  const sorted = [...observations].sort(byObservationReading);
  const hidden = sorted.slice(OBSERVERS_SHOWN_MAX);
  return {
    shown: sorted.slice(0, OBSERVERS_SHOWN_MAX),
    hiddenCount: hidden.length,
    hiddenClosedCount: hidden.filter((observation) => isClosedObservation(observation.status)).length,
  };
};

/** How many of the open tests held: a test that could not tell, or one already closed, is no attempt. */
export const testTally = (observations: ReadonlyArray<Pick<Observer, 'status' | 'result'>>): { prevented: number, total: number } => {
  const decided = observations.filter((observation) => !isClosedObservation(observation.status) && (observation.result === 'pass' || observation.result === 'fail'));
  return { prevented: decided.filter((observation) => observation.result === 'pass').length, total: decided.length };
};

export const distinctById = <T extends { id: string }>(entries: ReadonlyArray<T>): Array<T> => {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    if (seen.has(entry.id)) {
      return false;
    }
    seen.add(entry.id);
    return true;
  });
};
