import {
  AttackOutcome_FinancialFraudFundsTheft,
  AttackOutcome_ServiceDisruption,
} from './attack-outcomes-ids';

export const ATTACK_PATH_KEYS = [
  'outside_perimeter',
  'access_held_or_outside_perimeter',
  'already_inside',
  'access_assumed',
] as const;

export type AttackPathKey = (typeof ATTACK_PATH_KEYS)[number];

export interface PathWithoutInitialAccess {
  /** Names the path among a run's unplayable obstacles. */
  readonly key: AttackPathKey,
  /** The share of the outcome's attacks that take it, in [0, 1]. */
  readonly share: number,
  /** The Impact techniques it plays, parents. */
  readonly techniqueExternalIds: ReadonlyArray<string>,
}

/** Keyed by catalogue outcome id; an outcome absent here sends no attack around initial access. */
export const PATHS_WITHOUT_INITIAL_ACCESS: Readonly<Record<string, PathWithoutInitialAccess>> = {
  // The outcome's frequency counts DDoS incidents, which need no foothold.
  [AttackOutcome_ServiceDisruption]: { key: 'outside_perimeter', share: 1, techniqueExternalIds: ['T1498', 'T1499'] },
  // A floor: the BEC cases that start from a spoofed domain or an insider.
  [AttackOutcome_FinancialFraudFundsTheft]: { key: 'access_held_or_outside_perimeter', share: 0.05, techniqueExternalIds: ['T1657'] },
};

/** Where a scenario's attack starts, which the engine reads for an outcome ending on a harvest step only. */
export const SCENARIO_ENTRY_PATHS = ['any_initial_access', 'chosen_initial_access', 'already_inside', 'outside_perimeter'] as const;
export type ScenarioEntryPath = (typeof SCENARIO_ENTRY_PATHS)[number];
export const DEFAULT_SCENARIO_ENTRY_PATH: ScenarioEntryPath = 'any_initial_access';

/** How much of the chain a scenario prices: all of it, or none before the capture, taken as given. */
export const SCENARIO_FRAMINGS = ['full_chain', 'access_assumed'] as const;
export type ScenarioFraming = (typeof SCENARIO_FRAMINGS)[number];
export const DEFAULT_SCENARIO_FRAMING: ScenarioFraming = 'full_chain';

/**
 * A choice a scenario is offered when it is created, beyond the defaults every scenario takes, for an
 * outcome that declares it (`AttackOutcomeReference.scenarioProposals`).
 */
export const SCENARIO_PROPOSALS = ['entry_path', 'framing'] as const;
export type ScenarioProposal = (typeof SCENARIO_PROPOSALS)[number];
