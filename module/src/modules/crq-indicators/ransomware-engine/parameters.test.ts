import { describe, expect, it } from 'vitest';
import type { RansomwareEngineConfig, RansomwareEngineInputs } from './types';
import { REFERENCE_CONFIG } from './constants';
import { evaluateAtPoint, referenceEntryChanceOf } from './evaluate';
import { REFERENCE_WIZARD_INPUTS, REFERENCE_WIZARD_POINT } from './reference-fixture';
import { runRansomwareEngine } from './run';

const inputs = REFERENCE_WIZARD_INPUTS;
const point = REFERENCE_WIZARD_POINT;

describe('attemptPoint', () => {
  const reached: RansomwareEngineConfig = { ...REFERENCE_CONFIG, parameters: { ...REFERENCE_CONFIG.parameters, attemptPoint: 'reached-device' } };

  it('prices strictly higher when an attempt of the catalogue is counted after the entry', () => {
    const run = { worlds: 500, seed: 'attempt-point' };
    expect(runRansomwareEngine(inputs, reached, run).ale.mean).toBeGreaterThan(runRansomwareEngine(inputs, REFERENCE_CONFIG, run).ale.mean);
  });

  it('computes the entry chance of the reference posture, a share between 0 and 1', () => {
    const chance = referenceEntryChanceOf(inputs, reached);
    expect(chance).toBeGreaterThan(0);
    expect(chance).toBeLessThan(1);
  });

  it('does not move when the controls of the tenant change', () => {
    const bare: RansomwareEngineInputs = { ...inputs, controls: [] };
    expect(referenceEntryChanceOf(bare, reached)).toBe(referenceEntryChanceOf(inputs, reached));
  });

  it('moves when the reference posture changes', () => {
    const bareReference: RansomwareEngineConfig = { ...reached, referencePosture: [] };
    expect(referenceEntryChanceOf(inputs, bareReference)).toBeGreaterThan(referenceEntryChanceOf(inputs, reached));
  });
});

describe('stateShare', () => {
  it('never lowers the loss when the state share rises', () => {
    let previous = 0;
    for (const stateShare of [0, 0.2, 0.4, 0.6, 1]) {
      const { ale } = evaluateAtPoint({ ...point, stateShare }, inputs, REFERENCE_CONFIG);
      expect(ale).toBeGreaterThanOrEqual(previous);
      previous = ale;
    }
  });
});

describe('uncoveredTechniques', () => {
  const uses: RansomwareEngineInputs = { ...inputs, techniqueUses: { ...inputs.techniqueUses, T1189: 6, T1195: 4 } };
  const departures = { ...REFERENCE_CONFIG.departures, entrySharesFromTenant: true };
  const techniquesOf = (config: RansomwareEngineConfig): Array<string> =>
    evaluateAtPoint(point, uses, config).classes[0].lines.map((line) => line.technique);

  it('plays no line for T1189 and T1195 when their attempts are spread', () => {
    const techniques = techniquesOf({ ...REFERENCE_CONFIG, departures });
    expect(techniques).not.toContain('T1189');
    expect(techniques).not.toContain('T1195');
  });

  it('plays a line with attempts for each of them by default', () => {
    const config: RansomwareEngineConfig = { ...REFERENCE_CONFIG, departures, parameters: { ...REFERENCE_CONFIG.parameters, uncoveredTechniques: 'default-entry' } };
    const lines = evaluateAtPoint(point, uses, config).classes[0].lines;
    for (const technique of ['T1189', 'T1195'] as const) {
      const line = lines.find((candidate) => candidate.technique === technique);
      expect(line?.attempts, technique).toBeGreaterThan(0);
      expect(line?.enter, technique).toBeGreaterThan(0);
    }
  });

  it('lets a drive-by compromise land on nobody when the tenant has no people', () => {
    const config: RansomwareEngineConfig = { ...REFERENCE_CONFIG, departures, parameters: { ...REFERENCE_CONFIG.parameters, uncoveredTechniques: 'default-entry' } };
    const lines = evaluateAtPoint(point, { ...uses, people: null }, config).classes[0].lines;
    expect(lines.find((candidate) => candidate.technique === 'T1189')?.enter).toBe(0);
  });
});

describe('stepCombination', () => {
  const stacked: RansomwareEngineInputs = {
    ...inputs,
    controls: [
      ...inputs.controls.filter((control) => control.id !== 'EDR'),
      { id: 'EDR', strengthRung: 'L2', coverageBucket: 'L2', prevents: ['rights-a', 'reach-b', 'encrypt-a'] },
      { id: 'MSEG', strengthRung: 'L2', coverageBucket: 'L2', prevents: ['reach-a', 'reach-b'] },
    ],
  };
  const stackedPoint = { ...point, strength: { ...point.strength, MSEG: 0.44 }, coverage: { ...point.coverage, MSEG: 0.7 } };
  const config = (stepCombination: 'product' | 'strongest'): RansomwareEngineConfig => ({
    ...REFERENCE_CONFIG,
    departures: { ...REFERENCE_CONFIG.departures, stepsFromEdges: true },
    parameters: { ...REFERENCE_CONFIG.parameters, stepCombination },
  });
  const reachOf = (combination: 'product' | 'strongest') => evaluateAtPoint(stackedPoint, stacked, config(combination)).classes[0].lines[0];

  // Middle class, ease 1: NGFW 0.25 * 1, MSEG and EDR 0.44 * 0.7. reach-a is stopped by NGFW and MSEG, reach-b by EDR and MSEG.
  const firewall = 0.25;
  const other = 0.44 * 0.7;

  it('multiplies every preventing control by default', () => {
    const reach = 0.5 * (1 - firewall) * (1 - other) + 0.2 * (1 - other) * (1 - other) + 0.3;
    expect(reachOf('product').reachPass).toBeCloseTo(reach, 9);
  });

  it('keeps only the strongest preventing control of a technique', () => {
    const reach = 0.5 * (1 - other) + 0.2 * (1 - other) + 0.3;
    expect(reachOf('strongest').reachPass).toBeCloseTo(reach, 9);
    expect(reachOf('strongest').reachPass).toBeGreaterThan(reachOf('product').reachPass);
  });

  it('is the same when a technique has a single preventing control', () => {
    const single = evaluateAtPoint(point, inputs, config('strongest'));
    const product = evaluateAtPoint(point, inputs, config('product'));
    expect(single.ale).toBeCloseTo(product.ale, 9);
  });

  it('lists only the strongest control as applied', () => {
    const applied = reachOf('strongest').applied.filter((entry) => entry.step === 'reach' && entry.techniqueId === 'reach-b');
    expect(applied).toHaveLength(1);
  });
});
