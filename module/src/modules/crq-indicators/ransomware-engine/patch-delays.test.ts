import { describe, expect, it } from 'vitest';
import type { RansomwareEngineConfig, RansomwareEngineInputs, RansomwarePatchDelays } from './types';
import { RANSOMWARE_CONSTANTS, REFERENCE_CONFIG } from './constants';
import { priceLevers } from './levers';
import { measuredRemediationRange, patchOperatingEffectivenessOf } from './patch-delays';
import { REFERENCE_WIZARD_INPUTS } from './reference-fixture';
import { runRansomwareEngine } from './run';
import { drawWorlds, pointAt, remediationColumn } from './worlds';
import { evaluateAtPoint } from './evaluate';

const measured: RansomwareEngineConfig = { ...REFERENCE_CONFIG, departures: { ...REFERENCE_CONFIG.departures, patchMeasuredDelays: true } };
const rungs = RANSOMWARE_CONSTANTS.patchRemediationDays.value;
const minCves = RANSOMWARE_CONSTANTS.patchMeasuredMinCves.value;

const withPatch = (rung: 'L1' | 'L2' | 'L3', patchDelays?: RansomwarePatchDelays): RansomwareEngineInputs => ({
  ...REFERENCE_WIZARD_INPUTS,
  controls: [...REFERENCE_WIZARD_INPUTS.controls, { id: 'PATCH', strengthRung: rung, coverageBucket: 'L3', prevents: [] }],
  ...(patchDelays === undefined ? {} : { patchDelays }),
});
const closed = (count: number, days: number): RansomwarePatchDelays => ({ closedDays: new Array<number>(count).fill(days), openAgesDays: [] });
const open = (count: number, days: number): RansomwarePatchDelays => ({ closedDays: [], openAgesDays: new Array<number>(count).fill(days) });

describe('measuredRemediationRange', () => {
  it('reads nothing below the minimum count of fixed flaws, however many are still open', () => {
    expect(measuredRemediationRange(closed(minCves - 1, 3), minCves)).toBeNull();
    expect(measuredRemediationRange(open(100, 60), minCves)).toBeNull();
  });

  it('reads the empirical tenth, fiftieth and ninetieth percentiles, the open flaws at their age', () => {
    const delays: RansomwarePatchDelays = { closedDays: Array.from({ length: 90 }, (_, index) => index + 1), openAgesDays: Array.from({ length: 10 }, () => 200) };
    const range = measuredRemediationRange(delays, minCves);
    expect(range?.min).toBeCloseTo(10.9, 6);
    expect(range?.likely).toBeCloseTo(50.5, 6);
    expect(range?.max).toBeCloseTo(101, 6);
  });

  it('gives a window shorter than the strongest rung when thirty flaws were all fixed in three days', () => {
    const range = measuredRemediationRange(closed(30, 3), minCves);
    expect(range?.max).toBeLessThan(rungs.L3.min);
  });

  it('gives a window longer than the weakest rung when every flaw stayed open sixty days', () => {
    const delays: RansomwarePatchDelays = { closedDays: closed(minCves, 60).closedDays, openAgesDays: open(30, 60).openAgesDays };
    expect(measuredRemediationRange(delays, minCves)?.likely).toBeGreaterThan(rungs.L1.likely);
  });
});

describe('patchOperatingEffectivenessOf', () => {
  it('counts the share of flaws fixed within the rung\'s likely window, the open ones still within it left out', () => {
    const delays: RansomwarePatchDelays = { closedDays: [5, 8, 30, 40], openAgesDays: [3, 50] };
    expect(patchOperatingEffectivenessOf(delays, 'L3', RANSOMWARE_CONSTANTS)).toBeCloseTo(2 / 5, 12);
  });

  it('reads zero when every flaw is still open past the window', () => {
    expect(patchOperatingEffectivenessOf(open(30, 60), 'L1', RANSOMWARE_CONSTANTS)).toBe(0);
  });

  it('reads nothing for an unrated Patch Management or with no flaw past its window', () => {
    expect(patchOperatingEffectivenessOf(closed(30, 3), 'L0', RANSOMWARE_CONSTANTS)).toBeNull();
    expect(patchOperatingEffectivenessOf(open(30, 3), 'L3', RANSOMWARE_CONSTANTS)).toBeNull();
  });
});

describe('patchMeasuredDelays', () => {
  it('keeps the rung\'s range below the minimum count of observed flaws', () => {
    const inputs = withPatch('L2', closed(minCves - 1, 3));
    expect(remediationColumn(measured, 'seed', 200, 'L2', inputs.patchDelays)).toEqual(remediationColumn(measured, 'seed', 200, 'L2'));
  });

  it('reads the measured window in place of the rung\'s range', () => {
    const column = remediationColumn(measured, 'seed', 200, 'L1', closed(30, 3));
    expect(new Set(column)).toEqual(new Set([3]));
  });

  it('lowers the loss when the flaws are fixed faster than the rung says, and raises it when they stay open', () => {
    const aleOf = (inputs: RansomwareEngineInputs, config = measured) => runRansomwareEngine(inputs, config, { worlds: 500, seed: 'patch' }).ale.mean;
    const rung = aleOf(withPatch('L2'));
    expect(aleOf(withPatch('L2', closed(30, 3)))).toBeLessThan(rung);
    expect(aleOf(withPatch('L2', { closedDays: closed(minCves, 120).closedDays, openAgesDays: open(30, 120).openAgesDays }))).toBeGreaterThan(rung);
  });

  it('changes nothing, to the bit, when the departure is off', () => {
    const run = (inputs: RansomwareEngineInputs) => runRansomwareEngine(inputs, REFERENCE_CONFIG, { worlds: 300, seed: 'off' });
    const without = run(withPatch('L2'));
    const withDelays = run(withPatch('L2', closed(30, 3)));
    expect(withDelays.ale).toEqual(without.ale);
    expect(withDelays.levers).toEqual(without.levers);
    expect(withDelays.patchOperatingEffectiveness).toBeNull();
  });

  it('reports the operating effectiveness and the count of flaws it is read on', () => {
    const result = runRansomwareEngine(withPatch('L2', { closedDays: [...closed(20, 3).closedDays, ...closed(10, 40).closedDays], openAgesDays: [] }), measured, { worlds: 50, seed: 'oe' });
    expect(result.patchOperatingEffectiveness).toBeCloseTo(20 / 30, 12);
    expect(result.patchConfidence).toBe(30);
  });

  it('never prices a higher rung as a loss when the measured window is already shorter than it', () => {
    const inputs = withPatch('L2', closed(30, 1));
    const worlds = drawWorlds(inputs, measured, 300, 'lever');
    const baseline = new Float64Array(300).map((_, world) => evaluateAtPoint(pointAt(worlds, world, 1), inputs, measured).ale);
    const lever = priceLevers(inputs, measured, worlds, baseline).find((candidate) => candidate.controlExternalId === 'PATCH' && candidate.dimension === 'strength');
    expect(lever?.aleReductionMean).toBe(0);
  });
});

describe('operatingEffectiveness', () => {
  it('scales a control\'s strength by its drawn operating effectiveness, and changes nothing when none is set', () => {
    const plain = drawWorlds(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, 200, 'oe');
    const halved = drawWorlds(REFERENCE_WIZARD_INPUTS, { ...REFERENCE_CONFIG, operatingEffectiveness: { EDR: { min: 0.5, likely: 0.5, max: 0.5 } } }, 200, 'oe');
    expect(halved.strength.EDR).toEqual(plain.strength.EDR.map((value) => value * 0.5));
    expect(halved.strength.IDP).toEqual(plain.strength.IDP);
  });
});
