import type { UnusableDuration } from '../../controls/capability/constants';
import type { AttackRunOutcomes } from './attack-run-evaluation';
import type { DecryptionArrivalReadings } from './decryption-horizon';
import { DECRYPTION_HORIZON_SURVEY_YEAR, decryptionArrivalReadings } from './decryption-horizon';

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

/**
 * The arrival readings at the end of the data's sensitivity, the probability that the data is
 * decrypted while still sensitive, with the year it ends in; data sensitive forever reads the
 * survey's last timeframe and has no end year.
 */
export const readingsAtSensitivityEnd = (decryptLater: DecryptLaterLoss): { endYear: number | null, readings: DecryptionArrivalReadings } => {
  const endYear = decryptLater.sensitivityLifetimeYears === null ? null : decryptLater.harvestYear + decryptLater.sensitivityLifetimeYears;
  return {
    endYear,
    readings: decryptionArrivalReadings(endYear === null ? Number.POSITIVE_INFINITY : endYear - DECRYPTION_HORIZON_SURVEY_YEAR),
  };
};

/**
 * Whether a run's decrypted-while-sensitive share was priced under another lifetime than the one in
 * `decryptLater`, for a run that did not record its own. The arrivals are drawn stratified, so a share
 * sits within one world of the curve's reading at the lifetime it priced; two worlds leave a margin.
 */
export const sharePricedUnderAnotherLifetime = (decryptLater: DecryptLaterLoss, share: number, worlds: number): boolean =>
  Math.abs(share - readingsAtSensitivityEnd(decryptLater).readings.middle) > 2 / worlds;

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

/** The shortest lifetime a retention what-if offers, in whole years after the harvest. */
export const SHORTEST_RETENTION_YEARS = 1;

/**
 * The whole-year lifetimes shorter than the run's own that a retention what-if prices, up to the first
 * one ending after every finite arrival the worlds drew: from there on a lifetime prices as forever
 * does, so a shorter one than that saves nothing over it.
 */
export const shorterLifetimesOf = (decryptLater: DecryptLaterLoss, arrivalYears: Float64Array): Array<number> => {
  let latest = Number.NEGATIVE_INFINITY;
  for (const year of arrivalYears) {
    if (Number.isFinite(year) && year > latest) {
      latest = year;
    }
  }
  const pastEveryArrival = Number.isFinite(latest) ? Math.floor(latest - decryptLater.harvestYear) + 1 : 0;
  const ceiling = Math.min(pastEveryArrival, decryptLater.sensitivityLifetimeYears ?? Number.POSITIVE_INFINITY);
  return Array.from({ length: Math.max(0, ceiling - SHORTEST_RETENTION_YEARS) }, (_, index) => SHORTEST_RETENTION_YEARS + index);
};

/**
 * What a shorter lifetime saves in each world. A world the shorter lifetime still prices reads
 * decrypted while sensitive under the run's lifetime too, and the step weighs its links alike under
 * both, so its loss is the run's own: the saving is the run's loss in the worlds it no longer prices.
 */
export const retentionSavingsOf = (
  decryptLater: DecryptLaterLoss,
  lifetimeYears: number,
  aleByWorld: Float64Array,
  arrivalYears: Float64Array,
): Float64Array => {
  const shorter = { ...decryptLater, sensitivityLifetimeYears: lifetimeYears };
  return aleByWorld.map((ale, world) => (decryptedWhileSensitive(shorter, arrivalYears[world]) ? 0 : ale));
};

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
