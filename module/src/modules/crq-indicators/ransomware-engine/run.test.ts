import { describe, expect, it } from 'vitest';
import { POC_CONFIG, REFERENCE_CONFIG } from './constants';
import { REFERENCE_WIZARD_INPUTS } from './reference-fixture';
import { runRansomwareEngine } from './run';

const result = runRansomwareEngine(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, { worlds: 2000, seed: 'run' });

describe('runRansomwareEngine', () => {
  it('splits the attempts into four shares summing to 1', () => {
    const { notEntered, stoppedInChain, contained, encrypted } = result.outcomes;
    expect(notEntered + stoppedInChain + contained + encrypted).toBeCloseTo(1, 9);
    for (const share of [notEntered, stoppedInChain, contained, encrypted]) {
      expect(share).toBeGreaterThanOrEqual(0);
    }
  });

  it('keeps one row per technique and per attacker class', () => {
    expect(result.byTechnique.map((row) => row.technique)).toEqual(['T1190+T1133', 'T1078', 'T1566', 'T1199']);
    expect(result.byClass.map((row) => row.attackerClass)).toEqual(['middle', 'state']);
    expect(result.byTechnique.reduce((sum, row) => sum + row.successfulEntryShare, 0)).toBeCloseTo(1, 9);
    expect(result.byClass.reduce((sum, row) => sum + row.share, 0)).toBeCloseTo(1, 9);
  });

  it('adds the loss of the techniques up to the mean loss', () => {
    expect(result.byTechnique.reduce((sum, row) => sum + row.aleMean, 0)).toBeCloseTo(result.ale.mean, 6);
    expect(result.byClass.reduce((sum, row) => sum + row.aleMean, 0)).toBeCloseTo(result.ale.mean, 6);
  });

  it('relates the number of encryptions to the chance of success of an attempt', () => {
    expect(result.lef.mean).toBeGreaterThan(0);
    expect(result.successPerAttempt.mean).toBeGreaterThan(0);
    expect(result.successPerAttempt.mean).toBeLessThan(1);
  });

  it('gives an annual loss curve whose mean is close to the mean loss', () => {
    expect(result.annualLoss.years).toBe(20_000);
    expect(result.annualLoss.mean).toBeGreaterThan(result.ale.mean * 0.7);
    expect(result.annualLoss.mean).toBeLessThan(result.ale.mean * 1.3);
  });

  it('is repeatable for a seed', () => {
    const again = runRansomwareEngine(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, { worlds: 2000, seed: 'run' });
    expect(again.ale).toEqual(result.ale);
  });
});

describe('runRansomwareEngine levers', () => {
  it('prices the levers of the controls on the run\'s own worlds', () => {
    expect(result.levers.length).toBeGreaterThan(0);
    expect(result.levers.every((lever) => lever.aleReductionMean >= 0)).toBe(true);
  });
});

describe('runRansomwareEngine on the proof of concept configuration', () => {
  it('prices a finite loss with every departure on', () => {
    const poc = runRansomwareEngine(REFERENCE_WIZARD_INPUTS, POC_CONFIG, { worlds: 500, seed: 'poc' });
    expect(Number.isFinite(poc.ale.mean)).toBe(true);
    expect(poc.ale.mean).toBeGreaterThan(0);
  });
});

describe('runRansomwareEngine plans', () => {
  const edr = { controlExternalId: 'EDR', strengthRung: 'L3', coverageBucket: 'L3' } as const;
  const priced = runRansomwareEngine(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, {
    worlds: 500,
    seed: 'plans',
    plans: [{ planId: 'one', upgrades: [edr] }, { planId: 'none', upgrades: [] }],
  });

  it('prices every plan asked for on the run\'s own worlds, in the order asked', () => {
    expect(priced.plans.map((plan) => plan.planId)).toEqual(['one', 'none']);
    expect(priced.plans[0].aleReductionMean).toBeGreaterThan(0);
    expect(priced.plans[1].aleReductionMean).toBe(0);
  });

  it('answers no plan when none is asked', () => {
    expect(result.plans).toEqual([]);
  });

  it('leaves the baseline untouched by the plans asked', () => {
    const alone = runRansomwareEngine(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, { worlds: 500, seed: 'plans' });
    expect(priced.ale).toEqual(alone.ale);
  });
});
