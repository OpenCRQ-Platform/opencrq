import type { UnusableDuration } from '../../controls/capability/constants';
import type { AttackRunOutcomes } from './attack-run-evaluation';

/**
 * The decrypt-later step of a harvest: what was captured is read once a quantum computer can break
 * its key exchange, off the estate, so no technique plays it. A renders-unusable link contests it
 * where its protection outlasts the data's sensitivity.
 */

export interface DecryptLaterLoss {
  /** The calendar year the data is harvested in. */
  readonly harvestYear: number,
  /** Whole years the data stays sensitive after its harvest; null when it stays sensitive forever. */
  readonly sensitivityLifetimeYears: number | null,
}

/** Whether a world whose decrypting quantum computer arrives in `arrivalYear` reads the harvested data while it is still sensitive. */
export const decryptedWhileSensitive = (decryptLater: DecryptLaterLoss, arrivalYear: number): boolean =>
  arrivalYear < decryptLater.harvestYear + (decryptLater.sensitivityLifetimeYears ?? Number.POSITIVE_INFINITY);

/**
 * Whether a link keeps the data unreadable until its sensitivity ends in a world: classical
 * cryptography holds until the drawn arrival, post-quantum cryptography beyond it. With no loss to
 * weigh, the data is read as decrypted while sensitive in every world, as its loss counts in all.
 */
export const outlastsSensitivity = (duration: UnusableDuration, loss: DecryptLaterLoss | null, arrivalYear: number): boolean =>
  duration === 'beyond_quantum_horizon' || (loss !== null && !decryptedWhileSensitive(loss, arrivalYear));

/**
 * A capture the step leaves unreadable is an attack that failed, not a cheaper impact: it moves to
 * `blocked`, and an eviction, which happened before the capture, stays one.
 */
export const afterDecryptLater = (outcomes: AttackRunOutcomes, decrypted: number): AttackRunOutcomes => {
  if (decrypted === 1) {
    return outcomes;
  }
  const impactDetected = outcomes.impactDetected * decrypted;
  const impactUndetected = outcomes.impactUndetected * decrypted;
  return {
    blocked: outcomes.blocked + (outcomes.impactDetected - impactDetected) + (outcomes.impactUndetected - impactUndetected),
    evicted: outcomes.evicted,
    impactDetected,
    impactUndetected,
  };
};
