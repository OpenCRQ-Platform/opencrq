import { describe, expect, it } from 'vitest';
import type { CoverageBucket, StrengthRung } from '../../controls/capability/constants';
import type { RansomwareEngineInputs } from './types';
import { REFERENCE_CONFIG } from './constants';
import { REFERENCE_WIZARD_INPUTS } from './reference-fixture';
import { drawWorlds, pointAt } from './worlds';

const WORLDS = 20_000;
const SMALL = 2000;

describe('drawWorlds', () => {
  const worlds = drawWorlds(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, WORLDS, 'seed');

  it('draws every quantity as a column of one cell per world', () => {
    for (const column of [worlds.attempts, worlds.magnitude, worlds.openShare, worlds.adminShare, worlds.stateShare, worlds.strength.EDR, worlds.coverage.EDR]) {
      expect(column).toHaveLength(WORLDS);
    }
  });

  it('gives a PERT column its theoretical mean', () => {
    const mean = worlds.attempts.reduce((sum, value) => sum + value, 0) / WORLDS;
    expect(mean).toBeCloseTo((0.04 + 4 * 0.085 + 0.18) / 6, 3);
  });

  it('leaves every other column bit for bit the same when a control is removed', () => {
    const small = drawWorlds(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, SMALL, 'seed');
    const without = drawWorlds(
      { ...REFERENCE_WIZARD_INPUTS, controls: REFERENCE_WIZARD_INPUTS.controls.filter((control) => control.id !== 'PAM') },
      REFERENCE_CONFIG,
      SMALL,
      'seed',
    );
    expect(without.strength.PAM).toBeUndefined();
    for (const id of ['SEG', 'IDP', 'EDR', 'NGFW']) {
      expect(without.strength[id]).toEqual(small.strength[id]);
      expect(without.coverage[id]).toEqual(small.coverage[id]);
    }
    expect(without.attempts).toEqual(small.attempts);
    expect(without.openShare).toEqual(small.openShare);
    expect(without.stateShare).toEqual(small.stateShare);
  });

  it('gives the same columns for the same seed and other ones for another', () => {
    const first = drawWorlds(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, SMALL, 'seed');
    const again = drawWorlds(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, SMALL, 'seed');
    expect(again.attempts).toEqual(first.attempts);
    expect(again.strength.EDR).toEqual(first.strength.EDR);
    const other = drawWorlds(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, SMALL, 'other');
    expect(other.attempts).not.toEqual(first.attempts);
  });

  it('draws a fully covered control as 0.85 + 0.15 * Beta(5, 1), a mean of 0.975', () => {
    const mean = worlds.coverage.PAM.reduce((sum, value) => sum + value, 0) / WORLDS;
    expect(mean).toBeCloseTo(0.975, 3);
    expect(worlds.coverage.PAM.every((value) => value >= 0.85 && value <= 1)).toBe(true);
    expect(new Set(worlds.coverage.PAM).size).toBeGreaterThan(1000);
  });

  it('holds an undeployed control at 0', () => {
    const undeployed = drawWorlds(
      { ...REFERENCE_WIZARD_INPUTS, controls: [{ id: 'ZTNA', strengthRung: 'L0', coverageBucket: 'L0', prevents: [] }] },
      REFERENCE_CONFIG,
      100,
      'seed',
    );
    expect(undeployed.strength.ZTNA.every((value) => value === 0)).toBe(true);
    expect(undeployed.coverage.ZTNA.every((value) => value === 0)).toBe(true);
  });

  it('reads the open share of a flaw from its arrival and its remediation time', () => {
    const mean = worlds.openShare.reduce((sum, value) => sum + value, 0) / WORLDS;
    expect(mean).toBeGreaterThan(0.05);
    expect(mean).toBeLessThan(0.4);
    expect(worlds.openShare.every((value) => value >= 0 && value < 1)).toBe(true);
  });
});

describe('PATCH acts through the remediation time', () => {
  const patch = (strengthRung: StrengthRung, coverageBucket: CoverageBucket) => ({
    ...REFERENCE_WIZARD_INPUTS,
    controls: [...REFERENCE_WIZARD_INPUTS.controls, { id: 'PATCH', strengthRung, coverageBucket, prevents: [] }],
  });
  const meanOf = (column: Float64Array): number => column.reduce((sum, value) => sum + value, 0) / column.length;
  const openMean = (inputs: RansomwareEngineInputs): number => meanOf(drawWorlds(inputs, REFERENCE_CONFIG, SMALL, 'patch').openShare);

  it('keeps the default remediation time when PATCH is not declared, or at L0', () => {
    const absent = drawWorlds(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, SMALL, 'patch').openShare;
    expect(drawWorlds(patch('L0', 'L0'), REFERENCE_CONFIG, SMALL, 'patch').openShare).toEqual(absent);
    expect(drawWorlds(patch('L0', 'L2'), REFERENCE_CONFIG, SMALL, 'patch').openShare).toEqual(absent);
    expect(drawWorlds(patch('L2', 'L0'), REFERENCE_CONFIG, SMALL, 'patch').openShare).toEqual(absent);
  });

  it('lowers the open share as the rung rises', () => {
    const l1 = openMean(patch('L1', 'L3'));
    const l2 = openMean(patch('L2', 'L3'));
    const l3 = openMean(patch('L3', 'L3'));
    expect(l1).toBeLessThan(openMean(REFERENCE_WIZARD_INPUTS));
    expect(l2).toBeLessThan(l1);
    expect(l3).toBeLessThan(l2);
  });

  it('never lengthens the remediation time of a world as the rung rises', () => {
    let previous = drawWorlds(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, SMALL, 'patch').defaultDays;
    for (const rung of ['L1', 'L2', 'L3'] as const) {
      const days = drawWorlds(patch(rung, 'L3'), REFERENCE_CONFIG, SMALL, 'patch').remediation;
      expect(days).not.toBeNull();
      for (let world = 0; world < SMALL; world += 1) {
        expect(days?.[world], `${rung} world ${world}`).toBeLessThanOrEqual(previous[world]);
      }
      previous = days ?? previous;
    }
  });

  it('blends the rung and the default time by coverage', () => {
    const narrow = openMean(patch('L3', 'L1'));
    const wide = openMean(patch('L3', 'L3'));
    expect(wide).toBeLessThan(narrow);
    expect(narrow).toBeLessThan(openMean(REFERENCE_WIZARD_INPUTS));
  });

  it('redraws only the PATCH columns when its rung changes', () => {
    const low = drawWorlds(patch('L1', 'L2'), REFERENCE_CONFIG, SMALL, 'patch');
    const high = drawWorlds(patch('L3', 'L2'), REFERENCE_CONFIG, SMALL, 'patch');
    expect(high.openShare).not.toEqual(low.openShare);
    expect(high.attempts).toEqual(low.attempts);
    expect(high.coverage.PATCH).toEqual(low.coverage.PATCH);
    for (const id of ['SEG', 'IDP', 'EDR', 'PAM', 'NGFW']) {
      expect(high.strength[id]).toEqual(low.strength[id]);
      expect(high.coverage[id]).toEqual(low.coverage[id]);
    }
  });

  it('reads the open share of a world from the swapped PATCH columns', () => {
    const base = drawWorlds(patch('L1', 'L2'), REFERENCE_CONFIG, SMALL, 'patch');
    const raised = drawWorlds(patch('L3', 'L3'), REFERENCE_CONFIG, SMALL, 'patch');
    const swapped = new Map([['PATCH', { strength: raised.strength.PATCH, coverage: raised.coverage.PATCH, remediation: raised.remediation }]]);
    for (let world = 0; world < 50; world += 1) {
      expect(pointAt(base, world, 1, swapped).openShare).toBeCloseTo(raised.openShare[world], 12);
    }
  });
});
