import type { CoverageBucket, StrengthRung } from '../../controls/capability/constants';
import type { DeclaredEstateRow } from '../../declared-estate/service';
import type { ActorClass } from '../../threat-analyses/actor-classes';
import type { PertRange } from '../engine/attack-run-worlds';
import type { ChainStep, EntryTarget, InitialAccessTechnique, LossDriverRange, RansomwareEngineInputs, RansomwarePlanUpgrade, StepTechnique } from './types';
import { DECLARED_ESTATE_KINDS } from '../../declared-estate/constants';
import { foldToParentTechnique } from '../../threat-analyses/technique-weighting';
import { ENTRY_TARGET_IDS, ENTRY_TARGETS, RANSOMWARE_CONSTANTS } from './constants';

export interface RansomwareTenantControl {
  readonly controlId?: string,
  readonly capabilityExternalId: string,
  readonly strengthRung: StrengthRung,
  readonly coverageBucket: CoverageBucket,
  readonly preventTechniqueExternalIds: ReadonlyArray<string>,
}

/** What `runAttackRunEngine` already reads for a scenario, before the engine's own shapes. */
export interface RansomwareTenantSource {
  readonly tef: PertRange | null,
  readonly lossDrivers: ReadonlyArray<PertRange & { readonly downtime?: boolean }>,
  readonly declaredEstate: ReadonlyArray<DeclaredEstateRow>,
  readonly controls: ReadonlyArray<RansomwareTenantControl>,
  /** One entry per admitted attacker group, with the techniques of its repertoire. */
  readonly mixtureGroups: ReadonlyArray<{ readonly share: number, readonly actorClass: ActorClass, readonly techniqueExternalIds: ReadonlyArray<string> }>,
  /** The tactics (TA ids) each parent technique of the repertoires belongs to. */
  readonly tacticsByTechnique: ReadonlyMap<string, ReadonlyArray<string>>,
}

const INITIAL_ACCESS_TECHNIQUES: ReadonlyArray<InitialAccessTechnique> = ['T1078', 'T1190', 'T1133', 'T1566', 'T1199', 'T1189', 'T1195'];

const STEP_TACTICS: Readonly<Record<ChainStep, ReadonlyArray<string>>> = {
  rights: ['TA0004', 'TA0006'],
  reach: ['TA0007', 'TA0008'],
  encrypt: ['TA0040'],
};

const isInitialAccess = (techniqueExternalId: string): techniqueExternalId is InitialAccessTechnique =>
  (INITIAL_ACCESS_TECHNIQUES as ReadonlyArray<string>).includes(techniqueExternalId);

const peopleOf = (estate: ReadonlyArray<DeclaredEstateRow>): RansomwareEngineInputs['people'] => {
  const row = estate.find((candidate) => candidate.kind === 'people') ?? estate.find((candidate) => candidate.kind === 'workstations');
  return row === undefined ? null : { low: row.low, high: row.high };
};

/** The targets whose declared kinds answer that at least one is reachable from the Internet, in `ENTRY_TARGET_IDS` order. */
const exposedTargetsOf = (estate: ReadonlyArray<DeclaredEstateRow>): Array<EntryTarget> => {
  const exposedKinds = new Set<string>(estate.filter((row) => row.internetFacing === true && DECLARED_ESTATE_KINDS[row.kind].exposable).map((row) => row.kind));
  return ENTRY_TARGET_IDS.filter((target) => ENTRY_TARGETS[target].exposedBy?.some((kind) => exposedKinds.has(kind)) ?? false);
};

const stateShareOf = (groups: RansomwareTenantSource['mixtureGroups']): RansomwareEngineInputs['stateShare'] => {
  const total = groups.reduce((sum, group) => sum + group.share, 0);
  const state = groups.filter((group) => group.actorClass === 'state_sponsored').reduce((sum, group) => sum + group.share, 0);
  const likely = total === 0 ? 0 : state / total;
  const { low, high } = RANSOMWARE_CONSTANTS.stateShareSpread.value;
  return { min: likely * low, likely, max: Math.min(1, likely * high) };
};

const techniqueUsesOf = (groups: RansomwareTenantSource['mixtureGroups']): RansomwareEngineInputs['techniqueUses'] => {
  const uses: Partial<Record<InitialAccessTechnique, number>> = {};
  for (const group of groups) {
    for (const technique of new Set(group.techniqueExternalIds.map(foldToParentTechnique))) {
      if (isInitialAccess(technique)) {
        uses[technique] = (uses[technique] ?? 0) + 1;
      }
    }
  }
  return uses;
};

/** Each technique of a step weighs the shares of the groups whose repertoire holds it; an initial access technique is never a step. */
const stepTechniquesOf = (source: RansomwareTenantSource): RansomwareEngineInputs['stepTechniques'] => {
  const weights = new Map<string, number>();
  for (const group of source.mixtureGroups) {
    for (const technique of new Set(group.techniqueExternalIds.map(foldToParentTechnique))) {
      weights.set(technique, (weights.get(technique) ?? 0) + group.share);
    }
  }
  const stepOf = (step: ChainStep): Array<StepTechnique> => [...weights]
    .filter(([technique]) => !isInitialAccess(technique)
      && (source.tacticsByTechnique.get(technique) ?? []).some((tactic) => STEP_TACTICS[step].includes(tactic)))
    .map(([techniqueId, weight]) => ({ techniqueId, weight }));
  return { rights: stepOf('rights'), reach: stepOf('reach'), encrypt: stepOf('encrypt') };
};

/**
 * The engine's inputs from what the tenant declares. A scenario without a frequency or a loss
 * estimate still gets inputs, and is stored unpriced as the other engine's is.
 */
export const ransomwareInputsFromTenant = (source: RansomwareTenantSource): RansomwareEngineInputs | { readonly skipped: 'no-declared-estate' } => {
  if (source.declaredEstate.length === 0) {
    return { skipped: 'no-declared-estate' };
  }
  return {
    attemptsPerYear: source.tef === null ? { min: 0, likely: 0, max: 0 } : { min: source.tef.min, likely: source.tef.likely, max: source.tef.max },
    lossPerEncryption: source.lossDrivers.map(({ min, likely, max, downtime }): LossDriverRange => (downtime === true ? { min, likely, max, downtime } : { min, likely, max })),
    people: peopleOf(source.declaredEstate),
    exposedTargets: exposedTargetsOf(source.declaredEstate),
    controls: source.controls.map((control) => ({
      id: control.capabilityExternalId,
      strengthRung: control.strengthRung,
      coverageBucket: control.coverageBucket,
      prevents: [...new Set(control.preventTechniqueExternalIds.map(foldToParentTechnique))],
    })),
    techniqueUses: techniqueUsesOf(source.mixtureGroups),
    stepTechniques: stepTechniquesOf(source),
    stateShare: stateShareOf(source.mixtureGroups),
  };
};

/** A plan's moves as upgrades; a move that names no rung or no bucket leaves that axis where the control stands. */
export const ransomwarePlanUpgradesOf = (
  moves: ReadonlyArray<{ controlId: string, targetStrengthRung: StrengthRung | null, targetCoverageBucket: CoverageBucket | null }>,
  controls: ReadonlyArray<RansomwareTenantControl>,
): Array<RansomwarePlanUpgrade> => moves.flatMap((move) => {
  const control = controls.find((candidate) => candidate.controlId === move.controlId);
  return control === undefined ? [] : [{
    controlExternalId: control.capabilityExternalId,
    strengthRung: move.targetStrengthRung ?? control.strengthRung,
    coverageBucket: move.targetCoverageBucket ?? control.coverageBucket,
  }];
});
