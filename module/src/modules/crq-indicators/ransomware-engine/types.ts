import type { CoverageBucket, StrengthRung } from '../../controls/capability/constants';
import type { AnnualLossDistribution } from '../engine/annual-loss';
import type { PertRange } from '../engine/attack-run-worlds';
import type { AttackRunSpread } from '../engine/engine-run';
import type { CrqControlWhatIfZeroReason } from '../schema';
import type { RansomwareSourceId } from './sources';

export type Range = PertRange;
/** A loss driver's range; `downtime` marks the drivers priced assuming intact backups, which BKP scales. */
export type LossDriverRange = Range & { readonly downtime?: boolean };

export type InitialAccessTechnique = 'T1078' | 'T1190' | 'T1133' | 'T1566' | 'T1199' | 'T1189' | 'T1195';
/** An initial access technique line; the grouped line is what the reference model calls the remote entry, T1190 and T1133 in one. */
export type EntryLineId = InitialAccessTechnique | 'T1190+T1133';
export type ChainStep = 'rights' | 'reach' | 'encrypt';
export type RansomwareControlId = 'SEG' | 'IDP' | 'EDR' | 'PAM' | 'NGFW' | 'PATCH' | 'ZTNA' | 'MSEG' | 'SAT' | 'IPS' | 'WAF' | 'BKP';
/** Where a control acts at initial access: a technique, or one leg of it. */
export type EntryEffectKey =
  | 'T1566-delivery' | 'T1566-click' | 'T1566-credential' | 'T1078' | 'T1133-credential' | 'T1133-flaw' | 'T1190' | 'T1199'
  | 'privileged-credential';
/** What an entry technique lands on, each control covering it on its own. */
export type EntryTarget =
  | 'mailboxes' | 'employee-accounts' | 'privileged-accounts' | 'remote-access' | 'exposed-web-apps' | 'exposed-servers' | 'supplier-accounts';
export type AttackerClass = 'middle' | 'state';
export type DepartureId = 'splitRemoteEntry' | 'firewallOnce' | 'judgmentRanges' | 'logNormalAttempts' | 'stepsFromEdges' | 'entrySharesFromTenant'
  | 'sourcedEntryStrength' | 'entryTargets' | 'patchMeasuredDelays' | 'recoveryFromBackups';
export type ConstantKind = 'reference' | 'judgment' | 'sourced';
/** What a cell of a source grid rests on. */
export type CellKind = 'sourced' | 'judgment';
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
  /** Coverage on some targets, read under `entryTargets`; a target left out takes `coverageBucket`. */
  readonly targetCoverage?: Readonly<Partial<Record<EntryTarget, CoverageBucket>>>,
}

export interface StepTechnique {
  readonly techniqueId: string,
  readonly weight: number,
}

export interface RansomwareEngineInputs {
  /** Catalogue low / likely / high. */
  readonly attemptsPerYear: Range,
  /** One range per loss driver, summed per world. */
  readonly lossPerEncryption: ReadonlyArray<LossDriverRange>,
  /** Enabled user accounts; null when the tenant declares none. */
  readonly people: { readonly low: number, readonly high: number } | null,
  /** The targets the declared estate exposes to the Internet. */
  readonly exposedTargets: ReadonlyArray<EntryTarget>,
  readonly controls: ReadonlyArray<RansomwareControlInput>,
  /** Group counts per initial access technique, before normalisation. */
  readonly techniqueUses: Readonly<Partial<Record<InitialAccessTechnique, number>>>,
  readonly stepTechniques: Readonly<Record<ChainStep, ReadonlyArray<StepTechnique>>>,
  /** Share of attempts from state-sponsored attackers. */
  readonly stateShare: Range,
  /** The remediation delays of the critical flaws observed over the period, read under `patchMeasuredDelays`. */
  readonly patchDelays?: RansomwarePatchDelays,
}

export interface RansomwarePatchDelays {
  /** Days each fixed flaw stayed open. */
  readonly closedDays: ReadonlyArray<number>,
  /** Age of each flaw still open, a lower bound of its delay. */
  readonly openAgesDays: ReadonlyArray<number>,
}

/** A control's design effectiveness at one rung on one entry key, and the entry of the source grid it comes from. */
export interface EntryStrengthCell {
  readonly range: Range,
  readonly kind: CellKind,
  /** `<control>/<key>/<rung>`, the cell of the published source grid. */
  readonly sourceKey: string,
  /** The publications the value is read from, required on a `sourced` cell and context on a `judgment` one. */
  readonly sources?: ReadonlyArray<RansomwareSourceId>,
}

export type EntryStrengthGrid = Readonly<Partial<Record<RansomwareControlId, Readonly<Partial<Record<EntryEffectKey, Readonly<Record<'L1' | 'L2' | 'L3', EntryStrengthCell>>>>>>>>;

/** The share of an encryption's data and systems restored from backups at one rung, and the key of the source it comes from. */
export interface RecoveryCell {
  readonly range: Range,
  readonly kind: CellKind,
  /** `BKP/<key>`, the source the cell is read from. */
  readonly sourceKey: string,
  readonly sources?: ReadonlyArray<RansomwareSourceId>,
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
  /** Design effectiveness at initial access per control, entry key and rung, read in place of the common scale. */
  readonly entryStrength: Constant<EntryStrengthGrid>,
  /** Share of the exploitation of exposed services landing on web applications when servers are exposed too. */
  readonly exploitedWebAppShare: Constant<number>,
  /** Fixed flaws below which the measured remediation delays leave the rung's range in place. */
  readonly patchMeasuredMinCves: Constant<number>,
  /** Share of an encryption restored from backups at each Backup rung, read under `recoveryFromBackups`. */
  readonly backupRestoredShare: Constant<Readonly<Record<'L0' | 'L1' | 'L2' | 'L3', RecoveryCell>>>,
  /** Downtime of an encryption whose backups do not restore, as a multiple of the declared downtime. */
  readonly unrestoredDowntimeRatio: Constant<RecoveryCell>,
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
  /** Per control, the share of its design effectiveness it holds in operation; a control left out holds all of it. */
  readonly operatingEffectiveness?: Readonly<Partial<Record<RansomwareControlId, Range>>>,
}

/** One value per drawn quantity: what a world fixes for the whole year. */
export interface RansomwarePoint {
  readonly attempts: number,
  readonly magnitude: number,
  /** The loss of one encryption: `magnitude` with the downtime part scaled by what the backups restore. */
  readonly encryptedMagnitude: number,
  readonly openShare: number,
  readonly adminShare: number,
  readonly stateShare: number,
  readonly strength: Readonly<Record<string, number>>,
  readonly coverage: Readonly<Record<string, number>>,
  /** Strength at initial access keyed `<control>:<entry key>`; a missing key reads the control's common strength. */
  readonly entryStrength: Readonly<Record<string, number>>,
  /** Coverage on a target keyed `<control>:<target>`; a missing key reads the control's coverage. */
  readonly targetCoverage: Readonly<Record<string, number>>,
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

/** Why a control's upgraded rung moves the loss: the published or judged cell its effect is read from. */
export interface LeverExplanation {
  readonly controlId: string,
  /** The entry technique the control matters most on; null for a control that acts away from initial access. */
  readonly technique: EntryLineId | null,
  readonly target: EntryTarget | null,
  readonly rung: 'L1' | 'L2' | 'L3',
  /** The likely effect of the cell: a share of attempts stopped, or days a flaw stays open for PATCH, or the restored share for BKP. */
  readonly effectLikely: number,
  readonly sourceKey: string,
  readonly kind: CellKind,
}

/** What one control takes off the entry chance of one line at a point; shares of a line sum to `before - after`. */
export interface EntryContribution {
  readonly technique: EntryLineId,
  readonly controlId: string,
  readonly share: number,
  /** Entry chance of the line with none of its entry controls. */
  readonly before: number,
  /** Entry chance of the line with every control as declared. */
  readonly after: number,
  /** The cell the control reads on this line at its declared rung; null when it has none there, or under the common strength scale. */
  readonly sourceKey: string | null,
  readonly kind: CellKind | null,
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
  readonly explanation: LeverExplanation | null,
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
  /** What each control takes off each entry line, at the mean point of the worlds. */
  readonly entryContributions: ReadonlyArray<EntryContribution>,
  /** The plans asked for, in the order asked. */
  readonly plans: ReadonlyArray<RansomwarePlanResult>,
  /** Share of the critical flaws fixed within the declared rung's likely window; null under the reference model or with no flaw to judge. */
  readonly patchOperatingEffectiveness: number | null,
  /** Count of observed flaws the remediation delays are read on. */
  readonly patchConfidence: number,
}
