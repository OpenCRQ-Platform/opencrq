import type { ObservationResult, ObservationStatus } from './constants';

export interface OrderedObservation {
  observedAt: Date,
  status: ObservationStatus,
  result?: ObservationResult | null,
}

// At one instant one failing test of a run is enough, and a source still reporting outweighs its closing.
const weightAtOneInstant = (observation: OrderedObservation): number => {
  if (observation.status !== 'open') {
    return 0;
  }
  return observation.result === 'pass' ? 1 : 2;
};

/**
 * Whether `next`, received after `held`, replaces it: a later observation does, and one of the same
 * instant unless it weighs less. The source upsert (`upsertAssetEvidenceSourceBatch`) applies the
 * same rule in SQL.
 */
export const supersedesObservation = (next: OrderedObservation, held: OrderedObservation): boolean => {
  const delta = next.observedAt.getTime() - held.observedAt.getTime();
  return delta > 0 || (delta === 0 && weightAtOneInstant(next) >= weightAtOneInstant(held));
};

/** The observation that stands among several for one id, the later of two equals when they tie. */
export const latestObservation = <T extends OrderedObservation>(observations: ReadonlyArray<T>): T | undefined =>
  observations.reduce<T | undefined>((held, next) => (held === undefined || supersedesObservation(next, held) ? next : held), undefined);

/**
 * What a message does to the observation held for its id. An older one is ignored but still dates
 * the source's last report (`last_reported_at`): the source just listed it, so a statement closing
 * what a read left out must not close it.
 */
export const observationEffect = (next: OrderedObservation, held: OrderedObservation | undefined): 'apply' | 'refresh' =>
  held === undefined || supersedesObservation(next, held) ? 'apply' : 'refresh';
