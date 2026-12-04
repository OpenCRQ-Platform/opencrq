import { uuidv7 } from 'uuidv7';
import type { OutcomeEvidenceMode } from '../../attack-outcomes';
import type { EstateMode } from '../../organizations/constants';
import type { PertRange } from '../engine/attack-run-worlds';
import type { EngineRunRows } from '../result-fingerprint';
import type { crqIndicatorRunEntryControls, crqIndicatorRunEntryTechniques } from '../schema';
import type { RansomwareEngineConfig, RansomwareEngineResult } from './types';
import { annualLossColumns } from '../annual-loss-columns';

export interface RansomwareRunContext {
  readonly runId: string,
  readonly jobId: string | null,
  readonly readAt: Date,
  readonly inputsFingerprint: string,
  readonly riskScenarioId: string,
  readonly config: RansomwareEngineConfig,
  readonly tef: PertRange | null,
  readonly lossDriverCount: number,
  /** The controls the tenant holds, by the external id the engine reads them under. */
  readonly controlIdByExternalId: ReadonlyMap<string, string>,
  /** The scope version each plan held when the run read its targets, never the one it holds now. */
  readonly planScopeVersionById: ReadonlyMap<string, number>,
  readonly threatEvidence: { readonly evidenceMode: OutcomeEvidenceMode },
  readonly provenance: { readonly estateMode: EstateMode, readonly boostApplied: number },
  readonly admittedActorCount: number,
  /** What the run walked, read the way the attack run engine's runs state it. */
  readonly estate: { readonly assetCount: number, readonly techniqueCount: number, readonly coveredTechniqueCount: number },
}

/**
 * Every family a run of the ransomware engine writes. It computes its levers and its plans on every
 * run, so its profile names both whole, and it writes none of the attack run engine's other families.
 */
export const RANSOMWARE_RUN_PROFILE: ReadonlyArray<string> = ['levers', 'plans'];

/** Every row one run of the ransomware engine writes, in the shape the attack run engine's runs are stored in. */
export const ransomwareRunRows = (
  result: RansomwareEngineResult,
  context: RansomwareRunContext,
): EngineRunRows & {
  readonly entryTechniques: ReadonlyArray<typeof crqIndicatorRunEntryTechniques.$inferInsert>,
  readonly entryControls: ReadonlyArray<typeof crqIndicatorRunEntryControls.$inferInsert>,
} => {
  const hasFrequency = context.tef !== null;
  const priced = hasFrequency && context.lossDriverCount > 0;
  const frequency = (value: number): number | null => (hasFrequency ? value : null);
  const euros = (value: number): number | null => (priced ? value : null);
  const priceable = (value: number): number | null => (context.lossDriverCount > 0 ? value : null);
  const { runId } = context;

  const run = {
    id: runId,
    jobId: context.jobId,
    readAt: context.readAt,
    inputsFingerprint: context.inputsFingerprint,
    riskScenarioId: context.riskScenarioId,
    iterations: result.worlds,
    vulnerabilityP5: result.successPerAttempt.p5,
    vulnerabilityP50: result.successPerAttempt.p50,
    vulnerabilityP95: result.successPerAttempt.p95,
    vulnerabilityMean: result.successPerAttempt.mean,
    lefMean: frequency(result.lef.mean),
    lefP10: frequency(result.lef.p10),
    lefP90: frequency(result.lef.p90),
    aleMean: euros(result.ale.mean),
    aleP10: euros(result.ale.p10),
    aleP90: euros(result.ale.p90),
    magnitudeMean: priceable(result.magnitude.mean),
    magnitudeP10: priceable(result.magnitude.p10),
    magnitudeP90: priceable(result.magnitude.p90),
    techniqueCount: context.estate.techniqueCount,
    coveredTechniqueCount: context.estate.coveredTechniqueCount,
    estateAssetCount: context.estate.assetCount,
    threatEvidenceMode: context.threatEvidence.evidenceMode,
    admittedActorCount: context.admittedActorCount,
    outcomeBlocked: result.outcomes.notEntered + result.outcomes.stoppedInChain,
    outcomeEvicted: result.outcomes.contained,
    outcomeImpactDetected: 0,
    outcomeImpactUndetected: result.outcomes.encrypted,
    pathShareStoppedAtInitialAccess: null,
    pathShareDirect: null,
    pathShareLong: null,
    pathShareWithoutInitialAccess: null,
    calibrationVintage: context.config.vintage,
    tefMin: context.tef?.min ?? null,
    tefLikely: context.tef?.likely ?? null,
    tefMax: context.tef?.max ?? null,
    estateMode: context.provenance.estateMode,
    boostApplied: context.provenance.boostApplied,
    profile: [...RANSOMWARE_RUN_PROFILE],
    engine: 'ransomware-v4' as const,
    patchOperatingEffectiveness: result.patchConfidence === 0 ? null : result.patchOperatingEffectiveness,
    patchObservedCves: result.patchConfidence === 0 ? null : result.patchConfidence,
  };

  const entryTechniques = result.byTechnique.map((line) => ({
    id: uuidv7(),
    runId,
    techniqueExternalId: line.technique,
    attemptsMean: line.attempts,
    enterMean: line.enter,
    rightsPassMean: line.rightsPass,
    reachPassMean: line.reachPass,
    encryptPassMean: line.encryptPass,
    containmentMean: line.contained,
    aleMean: euros(line.aleMean),
    successfulEntryShare: line.successfulEntryShare,
  }));

  const entryControls = result.entryContributions.map((contribution) => ({
    id: uuidv7(),
    runId,
    techniqueExternalId: contribution.technique,
    controlExternalId: contribution.controlId,
    share: contribution.share,
    before: contribution.before,
    after: contribution.after,
    sourceKey: contribution.sourceKey,
    kind: contribution.kind,
  }));

  const controlWhatIfs = result.levers.flatMap((lever) => {
    const controlId = context.controlIdByExternalId.get(lever.controlExternalId);
    return controlId === undefined ? [] : [{
      id: uuidv7(),
      runId,
      controlId,
      controlKind: 'capability' as const,
      dimension: lever.dimension,
      currentStrength: lever.currentStrength,
      upgradedStrength: lever.upgradedStrength,
      currentCoverage: lever.currentCoverage,
      upgradedCoverage: lever.upgradedCoverage,
      aleReductionMean: euros(lever.aleReductionMean),
      aleReductionP10: euros(lever.aleReductionP10),
      aleReductionP90: euros(lever.aleReductionP90),
      zeroReason: lever.zeroReason,
      explanationTechnique: lever.explanation?.technique ?? null,
      explanationTarget: lever.explanation?.target ?? null,
      explanationRung: lever.explanation?.rung ?? null,
      explanationEffectLikely: lever.explanation?.effectLikely ?? null,
      explanationSourceKey: lever.explanation?.sourceKey ?? null,
      explanationKind: lever.explanation?.kind ?? null,
    }];
  });

  const planWhatIfs = result.plans.flatMap((plan) => {
    const planScopeVersion = context.planScopeVersionById.get(plan.planId);
    return planScopeVersion === undefined ? [] : [{
      id: uuidv7(),
      runId,
      planId: plan.planId,
      planScopeVersion,
      aleReductionMean: euros(plan.aleReductionMean),
      aleReductionP10: euros(plan.aleReductionP10),
      aleReductionP90: euros(plan.aleReductionP90),
    }];
  });

  return {
    priced,
    run,
    annualLoss: priced ? { id: runId, runId, ...annualLossColumns(result.annualLoss) } : null,
    groupScores: [],
    unplayableObstacles: [],
    reachGaps: [],
    planWhatIfs,
    budgetReviewResults: [],
    budgetReviewAnnualLosses: [],
    controlWhatIfs,
    failingFixWhatIfs: [],
    topRungWhatIfs: [],
    retentionWhatIfs: [],
    cveWhatIfs: [],
    techniqueWhatIfs: [],
    entryTechniques,
    entryControls,
  };
};
