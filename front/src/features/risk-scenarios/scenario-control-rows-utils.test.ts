import { describe, expect, it } from 'vitest';
import type { ScenarioControlPosture, WhatIfEntry } from './scenario-control-rows-utils';
import { bestAleReduction, firstGainingMove, groupWhatIfByControl, isControlAtMaximum, isMaximalStep, isWhatIfStale, measuredPostureSteps, measuredTopControls, rankControlMoves, selectTopControls } from './scenario-control-rows-utils';

const PQC = { controlId: 'pqc', externalId: 'DIT-PQC', name: 'DIT · Post-Quantum Key Exchange', named: null, strengthRung: 'L1', coverageBucket: 'L2' } as const;

const entry = (overrides: Partial<WhatIfEntry & { controlId: string }> = {}): WhatIfEntry & { controlId: string } => ({
  controlId: 'c1',
  controlKind: 'capability',
  dimension: 'strength',
  currentStrength: 'L1',
  upgradedStrength: 'L2',
  currentCoverage: 'L2',
  upgradedCoverage: 'L2',
  aleReductionMean: 1000,
  aleReductionP10: 800,
  aleReductionP90: 1200,
  zeroReason: null,
  ...overrides,
});

describe('groupWhatIfByControl', () => {
  it('should keep only known controls and order the levers deploy, strength, coverage', () => {
    const { whatIfByControl, hasWhatIfData } = groupWhatIfByControl([
      entry({ dimension: 'coverage' }),
      entry({ dimension: 'strength' }),
      entry({ dimension: 'deploy' }),
      entry({ controlId: 'unknown' }),
    ], new Set(['c1']));

    expect(hasWhatIfData).toBe(true);
    expect([...whatIfByControl.keys()]).toEqual(['c1']);
    expect(whatIfByControl.get('c1')!.map((held) => held.dimension)).toEqual(['deploy', 'strength', 'coverage']);
  });

  it('should report no data when no row carries a priced delta', () => {
    const { hasWhatIfData } = groupWhatIfByControl([entry({ aleReductionMean: null })], new Set(['c1']));

    expect(hasWhatIfData).toBe(false);
  });
});

describe('bestAleReduction', () => {
  it('should read the best priced lever and floor at zero', () => {
    expect(bestAleReduction([entry({ aleReductionMean: -50 }), entry({ aleReductionMean: 300 })])).toBe(300);
    expect(bestAleReduction([entry({ aleReductionMean: -50 })])).toBe(0);
    expect(bestAleReduction(undefined)).toBe(0);
  });
});

const posture = (overrides: Partial<ScenarioControlPosture> = {}): ScenarioControlPosture => ({
  id: 'c1',
  strengthRung: 'L1',
  coverageBucket: 'L2',
  ...overrides,
});

describe('rankControlMoves and firstGainingMove', () => {
  const controls = [{ id: 'c1', name: 'One' }, { id: 'c2', name: 'Two' }, { id: 'c3', name: 'Three' }, { id: 'c4', name: 'Four' }];

  it('should take as the best lever the first row of the tab that lowers the loss, on a mix of null, zero and tied gains', () => {
    const whatIfByControl = new Map([
      ['c1', [entry({ aleReductionMean: null, zeroReason: 'already-maximal' }), entry({ dimension: 'coverage', aleReductionMean: 0 })]],
      ['c2', [entry({ controlId: 'c2', aleReductionMean: 500 }), entry({ controlId: 'c2', dimension: 'coverage', aleReductionMean: 2000 })]],
      ['c3', [entry({ controlId: 'c3', aleReductionMean: 2000 })]],
    ]);

    const rows = rankControlMoves(controls, whatIfByControl, true);
    const firstGaining = rows.find((row) => (row.suggestion?.aleReductionMean ?? 0) > 0)!;

    expect(rows.map((row) => [row.control.id, row.suggestion?.aleReductionMean ?? null])).toEqual([
      ['c2', 2000], ['c3', 2000], ['c2', 500], ['c1', 0], ['c1', null], ['c4', null],
    ]);
    expect(firstGainingMove(rows)).toEqual({ control: firstGaining.control, aleReduction: firstGaining.suggestion!.aleReductionMean });
    expect(firstGainingMove(rows)).toEqual({ control: controls[1], aleReduction: 2000 });
  });

  it('should name no best lever when no move lowers the loss, or before any run priced one', () => {
    const whatIfByControl = new Map([['c1', [entry({ aleReductionMean: 0 }), entry({ aleReductionMean: null })]]]);

    expect(firstGainingMove(rankControlMoves(controls, whatIfByControl, true))).toBeNull();
    expect(rankControlMoves(controls, new Map([['c1', [entry()]]]), false).map((row) => row.suggestion)).toEqual([null, null, null, null]);
    expect(firstGainingMove(rankControlMoves(controls, new Map([['c1', [entry()]]]), false))).toBeNull();
  });
});

describe('isWhatIfStale', () => {
  it('should flag a control whose declared state moved since the run', () => {
    const { whatIfByControl } = groupWhatIfByControl([entry()], new Set(['c1']));

    expect(isWhatIfStale([posture()], whatIfByControl)).toBe(false);
    expect(isWhatIfStale([posture({ strengthRung: 'L2' })], whatIfByControl)).toBe(true);
  });
});

describe('isControlAtMaximum', () => {
  it('should require the top rung and full coverage', () => {
    expect(isControlAtMaximum(posture({ strengthRung: 'L3', coverageBucket: 'L3' }))).toBe(true);
    expect(isControlAtMaximum(posture({ strengthRung: 'L2', coverageBucket: 'L3' }))).toBe(false);
    expect(isControlAtMaximum(posture({ strengthRung: 'L3', coverageBucket: 'L2' }))).toBe(false);
  });
});

describe('isMaximalStep', () => {
  it('should read a step with nowhere to go from the stored pair, whatever the zero reason', () => {
    expect(isMaximalStep(entry({ currentStrength: 'L3', upgradedStrength: 'L3', zeroReason: 'estate-families' }))).toBe(true);
    expect(isMaximalStep(entry({ dimension: 'coverage', currentCoverage: 'L3', upgradedCoverage: 'L3' }))).toBe(true);
    expect(isMaximalStep(entry())).toBe(false);
    expect(isMaximalStep(entry({ dimension: 'deploy', currentStrength: 'L1', upgradedStrength: 'L1' }))).toBe(false);
  });
});

describe('selectTopControls', () => {
  it('should rank priced positive levers best first, capped, and skip unnamed controls', () => {
    const { whatIfByControl } = groupWhatIfByControl([
      entry({ controlId: 'c1', dimension: 'strength', aleReductionMean: 100 }),
      entry({ controlId: 'c1', dimension: 'coverage', aleReductionMean: 400 }),
      entry({ controlId: 'c2', dimension: 'deploy', aleReductionMean: 250 }),
      entry({ controlId: 'c3', dimension: 'deploy', aleReductionMean: 900 }),
      entry({ controlId: 'c2', dimension: 'strength', aleReductionMean: 0 }),
    ], new Set(['c1', 'c2', 'c3']));

    const controlById = new Map([
      ['c1', { externalId: 'IDP', name: 'Identity Platform (IdP, SSO, MFA, Conditional Access)' }],
      ['c2', { externalId: 'EDR', name: 'Endpoint Detection and Response' }],
    ]);
    const top = selectTopControls(whatIfByControl, controlById, 2);

    expect(top.map((row) => [row.controlId, row.externalId, row.dimension, row.aleReduction])).toEqual([['c1', 'IDP', 'coverage', 400], ['c2', 'EDR', 'deploy', 250]]);
  });

  it('should rank the measured levers with the others, the top rung taking the place of the same strength step', () => {
    const { whatIfByControl } = groupWhatIfByControl([
      entry({ controlId: 'pqc', dimension: 'strength', currentStrength: 'L2', upgradedStrength: 'L3', aleReductionMean: 500 }),
      entry({ controlId: 'pqc', dimension: 'coverage', aleReductionMean: 300 }),
      entry({ controlId: 'c2', dimension: 'deploy', aleReductionMean: 450 }),
    ], new Set(['pqc', 'c2']));
    const controlById = new Map([
      ['pqc', { externalId: 'DIT-PQC', name: 'DIT · Post-Quantum Key Exchange', strengthRung: 'L2' as const, coverageBucket: 'L1' as const }],
      ['c2', { externalId: 'EDR', name: 'Endpoint Detection and Response', strengthRung: 'L0' as const, coverageBucket: 'L0' as const }],
    ]);
    const measured = measuredTopControls([{
      ...PQC,
      strengthRung: 'L2',
      fixFailing: { failingAssets: 3, mean: 700 },
      topRung: { currentStrength: 'L2', upgradedStrength: 'L3', mean: 500 },
    }]);

    const top = selectTopControls(whatIfByControl, controlById, 4, measured);

    expect(top.map((row) => [row.controlId, row.dimension, row.measured?.kind ?? null, row.aleReduction])).toEqual([
      ['pqc', 'coverage', 'fix-failing', 700],
      ['pqc', 'strength', 'top-rung', 500],
      ['c2', 'deploy', null, 450],
      ['pqc', 'coverage', null, 300],
    ]);
  });

  it('should leave the ranking as it was without a measured lever', () => {
    const { whatIfByControl } = groupWhatIfByControl([entry({ aleReductionMean: 100 })], new Set(['c1']));
    const controlById = new Map([['c1', { externalId: 'IDP', name: 'Identity Platform' }]]);

    expect(selectTopControls(whatIfByControl, controlById, 3, [])).toEqual(selectTopControls(whatIfByControl, controlById, 3));
  });
});

describe('measuredTopControls', () => {
  it('should keep only the levers worth something', () => {
    expect(measuredTopControls([{ ...PQC, fixFailing: { failingAssets: 2, mean: 0 }, topRung: null }])).toEqual([]);
  });

  it('should read the control from its lever, a control acting on none of the scenario techniques included', () => {
    const [fix] = measuredTopControls([{ ...PQC, fixFailing: { failingAssets: 2, mean: 100 }, topRung: null }]);

    expect(fix).toMatchObject({
      controlId: 'pqc',
      externalId: 'DIT-PQC',
      name: 'DIT · Post-Quantum Key Exchange',
      named: null,
      currentStrength: 'L1',
      currentCoverage: 'L2',
      measured: { kind: 'fix-failing', failingAssets: 2 },
    });
  });
});

describe('measuredPostureSteps', () => {
  const { controlId: _controlId, ...step } = entry();

  it('should add the move to the top rung after the one-notch steps', () => {
    const steps = measuredPostureSteps([step], { state: 'amount', currentStrength: 'L1', upgradedStrength: 'L3', mean: 5000, p10: 1000, p90: 9000 }, 'L2');

    expect(steps).toHaveLength(2);
    expect(steps[1]).toMatchObject({ dimension: 'strength', currentStrength: 'L1', upgradedStrength: 'L3', currentCoverage: 'L2', upgradedCoverage: 'L2', aleReductionMean: 5000 });
  });

  it('should read a top rung worth nothing as a zero, and leave it out when a step makes the same move', () => {
    expect(measuredPostureSteps([], { state: 'zero', currentStrength: 'L2', upgradedStrength: 'L3' }, 'L2')[0].aleReductionMean).toBe(0);
    expect(measuredPostureSteps([{ ...step, currentStrength: 'L2', upgradedStrength: 'L3' }], { state: 'zero', currentStrength: 'L2', upgradedStrength: 'L3' }, 'L2')).toHaveLength(1);
  });

  it('should add nothing while the run offered or priced no top rung', () => {
    expect(measuredPostureSteps([step], { state: 'not-offered' }, 'L2')).toEqual([step]);
    expect(measuredPostureSteps([step], undefined, 'L2')).toEqual([step]);
  });
});
