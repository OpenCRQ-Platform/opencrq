import { describe, expect, it } from 'vitest';
import type { RansomwareRunContext } from './run-rows';
import { POC_CONFIG } from './constants';
import { REFERENCE_WIZARD_INPUTS } from './reference-fixture';
import { ransomwareRunRows } from './run-rows';
import { runRansomwareEngine } from './run';

const result = runRansomwareEngine(REFERENCE_WIZARD_INPUTS, POC_CONFIG, {
  worlds: 300,
  seed: 'rows',
  plans: [{ planId: 'plan-1', upgrades: [{ controlExternalId: 'EDR', strengthRung: 'L3', coverageBucket: 'L3' }] }, { planId: 'plan-gone', upgrades: [] }],
});

const context = (overrides: Partial<RansomwareRunContext> = {}): RansomwareRunContext => ({
  runId: 'run-1',
  jobId: 'job-1',
  readAt: new Date('2026-12-04T10:00:00Z'),
  inputsFingerprint: 'inputs',
  riskScenarioId: 'scenario-1',
  config: POC_CONFIG,
  tef: { min: 0.04, likely: 0.085, max: 0.18 },
  lossDriverCount: 1,
  controlIdByExternalId: new Map([['EDR', 'control-edr'], ['IDP', 'control-idp'], ['SEG', 'control-seg'], ['PAM', 'control-pam'], ['NGFW', 'control-ngfw']]),
  planScopeVersionById: new Map([['plan-1', 3]]),
  threatEvidence: { evidenceMode: 'attacker-mixture' },
  provenance: { estateMode: 'closed', boostApplied: 1 },
  admittedActorCount: 4,
  estate: { assetCount: 640, techniqueCount: 31, coveredTechniqueCount: 12 },
  ...overrides,
});

describe('ransomwareRunRows', () => {
  const rows = ransomwareRunRows(result, context());

  it('stamps the run with its engine, its vintage and the figures of the result', () => {
    expect(rows.run).toMatchObject({
      id: 'run-1',
      engine: 'ransomware-v4',
      calibrationVintage: 'poc',
      iterations: 300,
      aleMean: result.ale.mean,
      aleP10: result.ale.p10,
      aleP90: result.ale.p90,
      lefMean: result.lef.mean,
      magnitudeMean: result.magnitude.mean,
      vulnerabilityMean: result.successPerAttempt.mean,
      vulnerabilityP5: result.successPerAttempt.p5,
      tefMin: 0.04,
      tefMax: 0.18,
      profile: ['levers', 'plans'],
      pathShareDirect: null,
      pathShareLong: null,
    });
    expect(rows.priced).toBe(true);
  });

  it('states the declared estate and the technique coverage the way the attack run engine does', () => {
    expect(rows.run).toMatchObject({ estateAssetCount: 640, techniqueCount: 31, coveredTechniqueCount: 12 });
  });

  it('maps the four outcome shares to the stored three, summing to 1', () => {
    const { run } = rows;
    expect(run.outcomeBlocked).toBeCloseTo(result.outcomes.notEntered + result.outcomes.stoppedInChain, 12);
    expect(run.outcomeEvicted).toBe(result.outcomes.contained);
    expect(run.outcomeImpactDetected).toBe(0);
    expect(run.outcomeImpactUndetected).toBe(result.outcomes.encrypted);
    expect((run.outcomeBlocked ?? 0) + (run.outcomeEvicted ?? 0) + (run.outcomeImpactUndetected ?? 0)).toBeCloseTo(1, 9);
  });

  it('writes one row per technique with attempts, each with its share of the loss', () => {
    expect(rows.entryTechniques.map((row) => row.techniqueExternalId)).toEqual(result.byTechnique.map((row) => row.technique));
    expect(rows.entryTechniques.reduce((sum, row) => sum + (row.aleMean ?? 0), 0)).toBeCloseTo(result.ale.mean, 6);
    expect(rows.entryTechniques.every((row) => row.runId === 'run-1')).toBe(true);
  });

  it('writes one row per entry contribution, with the shares and chances of the result', () => {
    expect(result.entryContributions.length).toBeGreaterThan(0);
    expect(rows.entryControls).toHaveLength(result.entryContributions.length);
    expect(rows.entryControls[0]).toMatchObject({
      runId: 'run-1',
      techniqueExternalId: result.entryContributions[0].technique,
      controlExternalId: result.entryContributions[0].controlId,
      share: result.entryContributions[0].share,
      before: result.entryContributions[0].before,
      after: result.entryContributions[0].after,
    });
  });

  it('writes the explanation of an explained lever and nulls for an unexplained one', () => {
    const explained = result.levers.find((lever) => lever.explanation !== null && rows.controlWhatIfs.some((row) => row.dimension === lever.dimension))!;
    const { explanation } = explained;
    const row = rows.controlWhatIfs.find((candidate) => candidate.controlId === `control-${explained.controlExternalId.toLowerCase()}` && candidate.dimension === explained.dimension)!;
    expect(row).toMatchObject({
      explanationTechnique: explanation!.technique,
      explanationTarget: explanation!.target,
      explanationRung: explanation!.rung,
      explanationEffectLikely: explanation!.effectLikely,
      explanationSourceKey: explanation!.sourceKey,
      explanationKind: explanation!.kind,
    });
    const unexplained = ransomwareRunRows({ ...result, levers: result.levers.map((lever) => ({ ...lever, explanation: null })) }, context());
    expect(unexplained.controlWhatIfs.every((candidate) => candidate.explanationSourceKey === null && candidate.explanationEffectLikely === null)).toBe(true);
  });

  it('stores the patch operating effectiveness with the flaws it is read on, and nulls when none was observed', () => {
    const observed = ransomwareRunRows({ ...result, patchOperatingEffectiveness: 0.6, patchConfidence: 12 }, context());
    expect(observed.run).toMatchObject({ patchOperatingEffectiveness: 0.6, patchObservedCves: 12 });
    const none = ransomwareRunRows({ ...result, patchOperatingEffectiveness: 0.6, patchConfidence: 0 }, context());
    expect(none.run).toMatchObject({ patchOperatingEffectiveness: null, patchObservedCves: null });
  });

  it('keeps the levers of the controls the tenant holds, each tied to its control by external id', () => {
    expect(rows.controlWhatIfs.length).toBeGreaterThan(0);
    expect(rows.controlWhatIfs.every((row) => row.controlKind === 'capability' && row.runId === 'run-1')).toBe(true);
    const held = new Set(['control-edr', 'control-idp', 'control-seg', 'control-pam', 'control-ngfw']);
    expect(rows.controlWhatIfs.every((row) => held.has(row.controlId))).toBe(true);
  });

  it('writes no lever for a control the tenant does not hold', () => {
    const without = ransomwareRunRows(result, context({ controlIdByExternalId: new Map([['EDR', 'control-edr']]) }));
    expect(without.controlWhatIfs.length).toBeGreaterThan(0);
    expect(without.controlWhatIfs.every((row) => row.controlId === 'control-edr')).toBe(true);
  });

  it('writes a plan row under the scope version the run read, and none for a plan it has no version for', () => {
    expect(rows.planWhatIfs).toHaveLength(1);
    expect(rows.planWhatIfs[0]).toMatchObject({ runId: 'run-1', planId: 'plan-1', planScopeVersion: 3, aleReductionMean: result.plans[0].aleReductionMean });
  });

  it('writes the annual loss of a priced run and none of the other families of the attack run engine', () => {
    expect(rows.annualLoss).toMatchObject({ id: 'run-1', runId: 'run-1', years: result.annualLoss.years });
    expect(rows.groupScores).toEqual([]);
    expect(rows.reachGaps).toEqual([]);
    expect(rows.cveWhatIfs).toEqual([]);
    expect(rows.techniqueWhatIfs).toEqual([]);
    expect(rows.budgetReviewResults).toEqual([]);
    expect(rows.budgetReviewAnnualLosses).toEqual([]);
  });

  it('stores no euro for a scenario without a frequency or a loss estimate', () => {
    const unpriced = ransomwareRunRows(result, context({ tef: null }));
    expect(unpriced.priced).toBe(false);
    expect(unpriced.run).toMatchObject({ aleMean: null, aleP10: null, lefMean: null, tefMin: null });
    expect(unpriced.run.magnitudeMean).toBe(result.magnitude.mean);
    expect(ransomwareRunRows(result, context({ lossDriverCount: 0 })).run.magnitudeMean).toBeNull();
    expect(unpriced.annualLoss).toBeNull();
    expect(unpriced.entryTechniques.every((row) => row.aleMean === null)).toBe(true);
    expect(unpriced.controlWhatIfs.every((row) => row.aleReductionMean === null)).toBe(true);
    expect(ransomwareRunRows(result, context({ lossDriverCount: 0 })).priced).toBe(false);
  });
});
