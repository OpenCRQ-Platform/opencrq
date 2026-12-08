import { describe, expect, it } from 'vitest';
import type { EntryLineId, PointEvaluation, RansomwareEngineConfig, RansomwareEngineInputs, RansomwarePoint } from './types';
import { RANSOMWARE_CONSTANTS, RANSOMWARE_CONTROL_IDS, REFERENCE_CONFIG } from './constants';
import { evaluateAtPoint } from './evaluate';
import { priceLevers } from './levers';
import { REFERENCE_WIZARD_INPUTS, REFERENCE_WIZARD_POINT } from './reference-fixture';
import { drawWorlds, entryColumnKey, entryKeysOf, entryStrengthRangeOf, pointAt, strengthRangeOf } from './worlds';

const sourced: RansomwareEngineConfig = {
  ...REFERENCE_CONFIG,
  departures: { ...REFERENCE_CONFIG.departures, splitRemoteEntry: true, sourcedEntryStrength: true },
};
const split: RansomwareEngineConfig = { ...sourced, departures: { ...sourced.departures, sourcedEntryStrength: false } };
const inputs: RansomwareEngineInputs = {
  ...REFERENCE_WIZARD_INPUTS,
  controls: [
    ...REFERENCE_WIZARD_INPUTS.controls,
    { id: 'SAT', strengthRung: 'L2', coverageBucket: 'L3', prevents: [] },
    { id: 'IPS', strengthRung: 'L3', coverageBucket: 'L3', prevents: [] },
  ],
};
const cells = RANSOMWARE_CONSTANTS.entryStrength.value;

const middleLine = (evaluation: PointEvaluation, technique: EntryLineId) =>
  evaluation.classes.find((entry) => entry.attackerClass === 'middle')?.lines.find((line) => line.technique === technique);

/** The reference point with each listed control at strength `strength` on every entry cell and coverage `coverage`. */
const pointWith = (controls: Record<string, { strength: number, coverage: number }>, base: RansomwarePoint = REFERENCE_WIZARD_POINT): RansomwarePoint => {
  const entryStrength: Record<string, number> = { ...base.entryStrength };
  const strength: Record<string, number> = { ...base.strength };
  const coverage: Record<string, number> = { ...base.coverage };
  for (const [id, value] of Object.entries(controls)) {
    strength[id] = value.strength;
    coverage[id] = value.coverage;
    for (const key of entryKeysOf(RANSOMWARE_CONSTANTS, id)) {
      entryStrength[`${id}:${key}`] = value.strength;
    }
  }
  return { ...base, strength, coverage, entryStrength };
};

describe('entryStrengthRangeOf', () => {
  it('reads nothing at L0', () => {
    expect(entryStrengthRangeOf(RANSOMWARE_CONSTANTS, 'IDP', 'T1078', 'L0')).toEqual({ min: 0, likely: 0, max: 0 });
  });

  it('reads the sourced cell of the rung', () => {
    expect(entryStrengthRangeOf(RANSOMWARE_CONSTANTS, 'IDP', 'T1078', 'L3')).toEqual(cells.IDP?.T1078?.L3.range);
  });

  it('falls back on the common scale for a cell the grid does not hold', () => {
    expect(entryStrengthRangeOf(RANSOMWARE_CONSTANTS, 'NGFW', 'T1133-flaw', 'L2')).toEqual(strengthRangeOf(RANSOMWARE_CONSTANTS, 'L2'));
  });

  it('names a source entry and a kind for every cell', () => {
    for (const byKey of Object.values(cells)) {
      for (const byRung of Object.values(byKey)) {
        for (const cell of Object.values(byRung)) {
          expect(['sourced', 'judgment']).toContain(cell.kind);
          expect(cell.sourceKey).toMatch(/^[A-Z]+\/[\w-]+\/L[123]$/u);
          expect(cell.range.min).toBeLessThanOrEqual(cell.range.likely);
          expect(cell.range.likely).toBeLessThanOrEqual(cell.range.max);
        }
      }
    }
  });
});

describe('sourcedEntryStrength', () => {
  it('lists the awareness and intrusion prevention controls among the levers', () => {
    expect(RANSOMWARE_CONTROL_IDS).toEqual(expect.arrayContaining(['SAT', 'IPS']));
  });

  it('changes nothing, to the bit, when the departure is off, whatever awareness and intrusion prevention hold', () => {
    const without = evaluateAtPoint(REFERENCE_WIZARD_POINT, REFERENCE_WIZARD_INPUTS, split);
    const withNew = evaluateAtPoint(pointWith({ SAT: { strength: 0.9, coverage: 1 }, IPS: { strength: 0.9, coverage: 1 } }), inputs, split);
    expect(withNew.ale).toBe(without.ale);
  });

  it('lets through at most one minus the cell on valid accounts, for an identity platform at L3 fully covered', () => {
    const likely = cells.IDP?.T1078?.L3.range.likely ?? 0;
    const bare = pointWith({ IDP: { strength: 0, coverage: 1 }, PAM: { strength: 0, coverage: 0 } });
    const strong = pointWith({ IDP: { strength: likely, coverage: 1 }, PAM: { strength: 0, coverage: 0 } });
    const ratio = (middleLine(evaluateAtPoint(strong, inputs, sourced), 'T1078')?.enter ?? 1)
      / (middleLine(evaluateAtPoint(bare, inputs, sourced), 'T1078')?.enter ?? 1);
    expect(ratio).toBeCloseTo(1 - likely, 12);
  });

  it('reads the identity platform at its cell on valid accounts, not on the common scale', () => {
    const point: RansomwarePoint = { ...REFERENCE_WIZARD_POINT, entryStrength: { 'IDP:T1078': 0.99 }, coverage: { ...REFERENCE_WIZARD_POINT.coverage, IDP: 1 } };
    const common = evaluateAtPoint(point, inputs, split);
    const cell = evaluateAtPoint(point, inputs, sourced);
    expect(middleLine(cell, 'T1078')?.enter).toBeLessThan(middleLine(common, 'T1078')?.enter ?? 0);
  });

  it('leaves the click untouched with no awareness, and lowers phishing with it', () => {
    const none = evaluateAtPoint(pointWith({ SAT: { strength: 0, coverage: 1 } }), inputs, sourced);
    const trained = evaluateAtPoint(pointWith({ SAT: { strength: 0.5, coverage: 1 } }), inputs, sourced);
    const noSat = evaluateAtPoint(REFERENCE_WIZARD_POINT, REFERENCE_WIZARD_INPUTS, sourced);
    expect(middleLine(none, 'T1566')?.enter).toBe(middleLine(noSat, 'T1566')?.enter);
    expect(middleLine(trained, 'T1566')?.enter).toBeLessThan(middleLine(none, 'T1566')?.enter ?? 0);
    expect(middleLine(trained, 'T1566')?.applied.some((entry) => entry.controlId === 'SAT' && entry.step === 'entry')).toBe(true);
  });

  it('lowers the exploitation of exposed services and of remote access flaws with intrusion prevention', () => {
    const none = evaluateAtPoint(pointWith({ IPS: { strength: 0, coverage: 1 } }), inputs, sourced);
    const blocking = evaluateAtPoint(pointWith({ IPS: { strength: 0.5, coverage: 1 } }), inputs, sourced);
    expect(middleLine(blocking, 'T1190')?.enter).toBeLessThan(middleLine(none, 'T1190')?.enter ?? 0);
    expect(middleLine(blocking, 'T1133')?.enter).toBeLessThan(middleLine(none, 'T1133')?.enter ?? 0);
    expect(middleLine(blocking, 'T1078')?.enter).toBe(middleLine(none, 'T1078')?.enter);
  });

  it('lets the identity platform and privileged access act on trusted relationships', () => {
    const none = evaluateAtPoint(pointWith({ IDP: { strength: 0, coverage: 1 }, PAM: { strength: 0, coverage: 1 } }), inputs, sourced);
    const held = evaluateAtPoint(pointWith({ IDP: { strength: 0.5, coverage: 1 }, PAM: { strength: 0.5, coverage: 1 } }), inputs, sourced);
    expect(middleLine(held, 'T1199')?.enter).toBeCloseTo((middleLine(none, 'T1199')?.enter ?? 0) * 0.25, 12);
    expect(middleLine(evaluateAtPoint(REFERENCE_WIZARD_POINT, REFERENCE_WIZARD_INPUTS, split), 'T1199')?.enter).toBe(RANSOMWARE_CONSTANTS.supplierEntry.value);
  });

  it('draws one column per control and grid key, which another control moving leaves alone', () => {
    const worlds = drawWorlds(inputs, sourced, 200, 'entry');
    const raised = drawWorlds(
      { ...inputs, controls: inputs.controls.map((control) => (control.id === 'SAT' ? { ...control, strengthRung: 'L3' as const } : control)) },
      sourced, 200, 'entry',
    );
    expect(Object.keys(worlds.entryStrength)).toEqual(expect.arrayContaining([entryColumnKey('IDP', 'T1078'), entryColumnKey('SAT', 'T1566-click')]));
    expect(raised.entryStrength[entryColumnKey('IDP', 'T1078')]).toEqual(worlds.entryStrength[entryColumnKey('IDP', 'T1078')]);
    expect(raised.entryStrength[entryColumnKey('SAT', 'T1566-click')]).not.toEqual(worlds.entryStrength[entryColumnKey('SAT', 'T1566-click')]);
    expect(Object.keys(drawWorlds(inputs, split, 10, 'entry').entryStrength)).toEqual([]);
  });

  it('prices an awareness lever on its own cell', () => {
    const worlds = drawWorlds(inputs, sourced, 500, 'sat');
    const baseline = new Float64Array(500).map((_, world) => evaluateAtPoint(pointAt(worlds, world, 1), inputs, sourced).ale);
    const lever = priceLevers(inputs, sourced, worlds, baseline).find((candidate) => candidate.controlExternalId === 'SAT' && candidate.dimension === 'strength');
    expect(lever?.aleReductionMean).toBeGreaterThan(0);
  });
});
