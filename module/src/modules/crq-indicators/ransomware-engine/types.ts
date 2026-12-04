import type { CoverageBucket, StrengthRung } from '../../controls/capability/constants';
import type { AnnualLossDistribution } from '../engine/annual-loss';
import type { PertRange } from '../engine/attack-run-worlds';
import type { AttackRunSpread } from '../engine/engine-run';
import type { CrqControlWhatIfZeroReason } from '../schema';

export type Range = PertRange;

export type InitialAccessTechnique = 'T1078' | 'T1190' | 'T1133' | 'T1566' | 'T1199' | 'T1189' | 'T1195';
/** An initial access technique line; the grouped line is what the reference model calls the remote entry, T1190 and T1133 in one. */
export type EntryLineId = InitialAccessTechnique | 'T1190+T1133';
export type ChainStep = 'rights' | 'reach' | 'encrypt';
export type RansomwareControlId = 'SEG' | 'IDP' | 'EDR' | 'PAM' | 'NGFW' | 'PATCH' | 'ZTNA' | 'MSEG';
export type AttackerClass = 'middle' | 'state';
export type DepartureId = 'splitRemoteEntry' | 'firewallOnce' | 'judgmentRanges' | 'logNormalAttempts' | 'stepsFromEdges' | 'entrySharesFromTenant';
export type ConstantKind = 'reference' | 'judgment' | 'sourced';
export type JudgmentName = 'click' | 'validCredentialShare' | 'credentialLureShare' | 'remoteServiceCredentialShare';

/** A named number of the engine and where it comes from, which the report's cascade reads. */
export interface Constant<T> {
  readonly kind: ConstantKind,
  readonly value: T,
}

export interface ControlDeclaration {
  readonly id: string,
  readonly strengthRung: StrengthRung,
  readonly coverageBucket: CoverageBucket,
}

export interface RansomwareControlInput extends ControlDeclaration {
  /** Technique ids the control stops, matched exactly against the step techniques. */
  readonly prevents: ReadonlyArray<string>,
}

export interface StepTechnique {
  readonly techniqueId: string,
  readonly weight: number,
}

export interface RansomwareEngineInputs {
  /** Catalogue low / likely / high. */
  readonly attemptsPerYear: Range,
  /** One range per loss driver, summed per world. */
  readonly lossPerEncryption: ReadonlyArray<Range>,
  /** Enabled user accounts; null when the tenant declares none. */
  readonly people: { readonly low: number, readonly high: number } | null,
  /** Distinct internet-facing product lines, 0 if none. */
  readonly exposedLines: number,
  readonly controls: ReadonlyArray<RansomwareControlInput>,
  /** Group counts per initial access technique, before normalisation. */
  readonly techniqueUses: Readonly<Partial<Record<InitialAccessTechnique, number>>>,
  readonly stepTechniques: Readonly<Record<ChainStep, ReadonlyArray<StepTechnique>>>,
  /** Share of attempts from state-sponsored attackers. */
  readonly stateShare: Range,
}

/** Every number of the reference model, named. The reason of each is the JSDoc of its field. */
export interface RansomwareConstants {
  /** Share of entries the defenders contain before the attacker reaches the end of the chain. */
  readonly containmentShare: Constant<number>,
  /** Cost of a contained entry as a fraction of the loss of an encryption. */
  readonly containmentCostFraction: Constant<number>,
  /** Chance of an unknown flaw being open, per attacker class. */
  readonly unknownFlawFloor: Constant<Readonly<Record<AttackerClass, number>>>,
  /** Share of a defense's effect kept against the attacker class. */
  readonly ease: Constant<Readonly<Record<AttackerClass, number>>>,
  readonly strengthL1: Constant<Range>,
  readonly strengthL2: Constant<Range>,
  /** Judgment: the reference model never plays a mastered control, so the top rung extends the L2 spacing. */
  readonly strengthL3: Constant<Range>,
  readonly coverageL1: Constant<Range>,
  readonly coverageL2: Constant<Range>,
  /** The coverage a fully covered control holds at the point evaluation; its draw is `completeCoverage`. */
  readonly coverageL3: Constant<Range>,
  /** A fully covered control is drawn as `floor + (1 - floor) * Beta(shape, 1)`, so complete never means certain. */
  readonly completeCoverage: Constant<{ readonly floor: number, readonly shape: number }>,
  /** Messages in one phishing campaign. */
  readonly campaignSize: Constant<number>,
  /** Chance one message of a campaign is clicked. */
  readonly click: Constant<number>,
  /** Share of identity-based entries that carry a valid credential. */
  readonly validCredentialShare: Constant<number>,
  /** Share of lures that harvest a credential rather than deliver malware. */
  readonly credentialLureShare: Constant<number>,
  /** Chance an open flaw is exploited successfully. */
  readonly exploitedFlawPass: Constant<number>,
  /** Chance a supplier-side entry lands. */
  readonly supplierEntry: Constant<number>,
  /** Share of accounts hit that hold administrator rights. */
  readonly adminShare: Constant<Range>,
  /** Exploited-flaw arrivals per year. */
  readonly kevArrival: Constant<Range>,
  /** Days a flaw stays open before remediation when no Patch Management is declared. */
  readonly remediationDays: Constant<Range>,
  /**
   * Judgment: mean days, tail included, a known exploited flaw stays open under Patch Management at
   * each strength rung, every bound shorter than the default's and shorter as the rung rises, so no
   * world lengthens. PATCH acts through these only, never on the entry chance.
   */
  readonly patchRemediationDays: Constant<Readonly<Record<'L1' | 'L2' | 'L3', Range>>>,
  /** Rounded shares of each chain step and the control that stops them, `null` for the share nothing stops. */
  readonly stepShares: Constant<Readonly<Record<ChainStep, ReadonlyArray<{ readonly controlId: string | null, readonly share: number }>>>>,
  /** The group counts the reference model fixes per initial access technique, ignoring the tenant's mixture. */
  readonly fixedTechniqueUses: Constant<Readonly<Partial<Record<InitialAccessTechnique, number>>>>,
  /** Judgment: remote services are mostly entered with a stolen credential, so the likely value leans to it. */
  readonly remoteServiceCredentialShare: Constant<Range>,
  /** Judgment: a range around the reference model's fixed click chance. */
  readonly clickRange: Constant<Range>,
  /** Judgment: a range around the reference model's fixed valid credential share. */
  readonly validCredentialShareRange: Constant<Range>,
  /** Judgment: a range around the reference model's fixed credential lure share. */
  readonly credentialLureShareRange: Constant<Range>,
  /** Judgment: chance a workstation lands on a booby-trapped site, when T1189 is played. */
  readonly driveByEntry: Constant<number>,
  /** Judgment: chance a supply chain compromise lands, when T1195 is played; below the trusted supplier since it needs a poisoned release. */
  readonly supplyChainEntry: Constant<number>,
  /** Judgment: how far the tenant's state share is widened into a range around the weighted share, as factors. */
  readonly stateShareSpread: Constant<{ readonly low: number, readonly high: number }>,
}

export interface RansomwareEngineConfig {
  readonly vintage: string,
  readonly constants: RansomwareConstants,
  /** All false is the reference model. */
  readonly departures: Readonly<Record<DepartureId, boolean>>,
  readonly parameters: {
    /** What an attempt of the frequency catalogue counts. */
    readonly attemptPoint: 'initial-access' | 'reached-device',
    readonly uncoveredTechniques: 'spread' | 'default-entry',
    /** How the controls preventing one step technique combine: all of them multiplied, or the strongest alone. */
    readonly stepCombination: 'product' | 'strongest',
  },
  /** The average posture whose entry chance turns a reached-device attempt into an initial access one. */
  readonly referencePosture: ReadonlyArray<ControlDeclaration>,
}

/** One value per drawn quantity: what a world fixes for the whole year. */
export interface RansomwarePoint {
  readonly attempts: number,
  readonly magnitude: number,
  readonly openShare: number,
  readonly adminShare: number,
  readonly stateShare: number,
  readonly strength: Readonly<Record<string, number>>,
  readonly coverage: Readonly<Record<string, number>>,
  readonly judgments: Readonly<Record<JudgmentName, number>>,
}

export interface AppliedControl {
  readonly step: 'entry' | ChainStep,
  readonly techniqueId: string,
  readonly controlId: string,
}

/** One initial access technique of one attacker class at one point; chances are per attempt. */
export interface LineEvaluation {
  readonly technique: EntryLineId,
  readonly attempts: number,
  readonly enter: number,
  readonly rightsPass: number,
  readonly reachPass: number,
  readonly encryptPass: number,
  readonly containment: number,
  readonly encrypted: number,
  readonly loss: number,
  readonly applied: ReadonlyArray<AppliedControl>,
}

export interface ClassEvaluation {
  readonly attackerClass: AttackerClass,
  readonly share: number,
  readonly lines: ReadonlyArray<LineEvaluation>,
  readonly ale: number,
  readonly lef: number,
}

/** The step-by-step trace of one world. */
export interface PointEvaluation {
  readonly classes: ReadonlyArray<ClassEvaluation>,
  readonly attempts: number,
  readonly ale: number,
  readonly lef: number,
}

export interface TechniqueBreakdown {
  readonly technique: EntryLineId,
  readonly attempts: number,
  readonly enter: number,
  readonly rightsPass: number,
  readonly reachPass: number,
  readonly encryptPass: number,
  readonly contained: number,
  readonly encrypted: number,
  readonly aleMean: number,
  readonly successfulEntryShare: number,
}

export interface RansomwareLever {
  readonly controlExternalId: string,
  readonly dimension: 'strength' | 'coverage' | 'deploy',
  readonly currentStrength: StrengthRung,
  readonly upgradedStrength: StrengthRung,
  readonly currentCoverage: CoverageBucket,
  readonly upgradedCoverage: CoverageBucket,
  readonly aleReductionMean: number,
  readonly aleReductionP10: number,
  readonly aleReductionP90: number,
  readonly zeroReason: CrqControlWhatIfZeroReason | null,
}

export interface RansomwarePlanUpgrade {
  readonly controlExternalId: string,
  readonly strengthRung: StrengthRung,
  readonly coverageBucket: CoverageBucket,
}

export interface RansomwarePlanReduction {
  readonly aleReductionMean: number,
  readonly aleReductionP10: number,
  readonly aleReductionP90: number,
}

/** A treatment plan to price on the run's own worlds. */
export interface RansomwarePlanRequest {
  readonly planId: string,
  readonly upgrades: ReadonlyArray<RansomwarePlanUpgrade>,
}

export interface RansomwarePlanResult extends RansomwarePlanReduction {
  readonly planId: string,
}

export interface RansomwareEngineResult {
  readonly worlds: number,
  readonly ale: AttackRunSpread,
  readonly lef: AttackRunSpread,
  readonly successPerAttempt: AttackRunSpread,
  readonly magnitude: AttackRunSpread,
  /** Shares of the attempts, summing to 1. */
  readonly outcomes: { readonly notEntered: number, readonly stoppedInChain: number, readonly contained: number, readonly encrypted: number },
  readonly byTechnique: ReadonlyArray<TechniqueBreakdown>,
  readonly byClass: ReadonlyArray<{ readonly attackerClass: AttackerClass, readonly share: number, readonly successPerAttempt: number, readonly aleMean: number }>,
  readonly annualLoss: AnnualLossDistribution,
  readonly levers: ReadonlyArray<RansomwareLever>,
  /** The plans asked for, in the order asked. */
  readonly plans: ReadonlyArray<RansomwarePlanResult>,
}
