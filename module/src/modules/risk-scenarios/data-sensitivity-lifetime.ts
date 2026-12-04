import { AttackOutcome_Espionage } from '../attack-outcomes/data/attack-outcomes-ids';

/**
 * Harvest now, decrypt later: an adversary records encrypted data today, in transit or at rest,
 * and reads it once the cipher protecting it can be broken (a cryptographically relevant quantum
 * computer against today's public-key exchange). What the breach costs is then only the part of
 * that data still sensitive on the day it becomes readable.
 *
 * A scenario states it with two figures, set together or not at all: how many years the data it
 * targets stays sensitive, and how many years from now the adversary can decrypt it. A scenario
 * with neither is priced exactly as before.
 */

/** Longest lifetime or horizon a scenario can state, in years: past a century the figure means nothing. */
export const DATA_SENSITIVITY_MAX_YEARS = 100;

export interface DataSensitivityLifetime {
  /** How long the harvested data stays sensitive, in years from its capture. */
  readonly sensitivityLifetimeYears: number,
  /** In how many years the adversary is expected to decrypt what it harvests today. */
  readonly decryptionHorizonYears: number,
}

/**
 * The share of harvested data still sensitive once it can be decrypted. The data in scope is taken
 * as captured at a steady pace, each record sensitive for the stated lifetime: at the horizon, the
 * records whose remaining sensitivity outlives it are `1 - horizon / lifetime` of the whole. Data
 * decryptable today (horizon 0) loses nothing; a horizon at or past the lifetime prices no loss.
 */
export const stillSensitiveShare = ({ sensitivityLifetimeYears, decryptionHorizonYears }: DataSensitivityLifetime): number => {
  if (!(sensitivityLifetimeYears > 0)) {
    return 0;
  }
  return Math.min(1, Math.max(0, 1 - Math.max(0, decryptionHorizonYears) / sensitivityLifetimeYears));
};

/** Both figures, or `null` when the scenario states neither (or only one, which the database refuses). */
export const dataSensitivityLifetimeOf = (scenario: {
  sensitivityLifetimeYears?: number | null,
  decryptionHorizonYears?: number | null,
}): DataSensitivityLifetime | null => (
  scenario.sensitivityLifetimeYears == null || scenario.decryptionHorizonYears == null
    ? null
    : { sensitivityLifetimeYears: scenario.sensitivityLifetimeYears, decryptionHorizonYears: scenario.decryptionHorizonYears }
);

interface LossRange {
  readonly min: number,
  readonly likely: number,
  readonly max: number,
}

/**
 * The loss drivers a run prices, scaled by the share still sensitive at the horizon. Without a
 * lifetime the drivers are returned as they are, the same array, so an existing scenario's inputs
 * and fingerprint do not move.
 */
export const scaleLossDriversBySensitivity = <Range extends LossRange>(
  drivers: ReadonlyArray<Range>,
  lifetime: DataSensitivityLifetime | null,
): ReadonlyArray<Range> => {
  if (lifetime === null) {
    return drivers;
  }
  const share = stillSensitiveShare(lifetime);
  return drivers.map((driver) => ({ ...driver, min: driver.min * share, likely: driver.likely * share, max: driver.max * share }));
};

export interface RiskScenarioTemplate {
  readonly key: string,
  readonly name: string,
  readonly description: string,
  /** The catalog outcome the scenario prices: its id from `attack-outcomes-ids.ts`, derived per tenant with `deriveSeedId`. */
  readonly attackOutcomeCatalogId: string,
  readonly sensitivityLifetimeYears: number,
  readonly decryptionHorizonYears: number,
}

/**
 * The "Harvest now, decrypt later" template: a covert exfiltration (the Espionage outcome, whose
 * loss reaches confidentiality) of encrypted data, priced on what is still sensitive when it can be
 * read. The defaults are a starting point for the analyst: ten years of sensitivity, a decryption
 * horizon of eight years.
 */
export const HARVEST_NOW_DECRYPT_LATER_TEMPLATE: RiskScenarioTemplate = {
  key: 'harvest-now-decrypt-later',
  name: 'Harvest now, decrypt later',
  description: 'An adversary captures encrypted data in transit or at rest today and decrypts it once a cryptographically relevant quantum computer breaks the key exchange or encryption protecting it. The loss counts only the data still sensitive when it can be decrypted.',
  attackOutcomeCatalogId: AttackOutcome_Espionage,
  sensitivityLifetimeYears: 10,
  decryptionHorizonYears: 8,
};

export const RISK_SCENARIO_TEMPLATES: ReadonlyArray<RiskScenarioTemplate> = [HARVEST_NOW_DECRYPT_LATER_TEMPLATE];
