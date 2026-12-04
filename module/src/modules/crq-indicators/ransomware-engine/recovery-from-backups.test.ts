import { describe, expect, it } from 'vitest';
import type { RansomwareConstants, RansomwareEngineConfig, RansomwareEngineInputs, RansomwarePoint } from './types';
import { RANSOMWARE_CONSTANTS, REFERENCE_CONFIG } from './constants';
import { evaluateAtPoint } from './evaluate';
import { REFERENCE_WIZARD_INPUTS, REFERENCE_WIZARD_POINT } from './reference-fixture';
import { runRansomwareEngine } from './run';
import { drawWorlds, pointAt } from './worlds';

const on: RansomwareEngineConfig = { ...REFERENCE_CONFIG, departures: { ...REFERENCE_CONFIG.departures, recoveryFromBackups: true } };

const fixed = (value: number) => ({ min: value, likely: value, max: value });
const cell = (value: number) => ({ range: fixed(value), kind: 'judgment' as const, sourceKey: 'BKP/recovery/L0' });

const withRecovery = (config: RansomwareEngineConfig, restoredL0: number, ratio: number): RansomwareEngineConfig => {
  const constants: RansomwareConstants = {
    ...config.constants,
    backupRestoredShare: { kind: 'judgment', value: { ...config.constants.backupRestoredShare.value, L0: cell(restoredL0) } },
    unrestoredDowntimeRatio: { kind: 'judgment', value: cell(ratio) },
  };
  return { ...config, constants };
};

const tagged: RansomwareEngineInputs['lossPerEncryption'] = [fixed(600_000), { ...fixed(400_000), downtime: true }];
const untagged: RansomwareEngineInputs['lossPerEncryption'] = [fixed(600_000), fixed(400_000)];
const withLoss = (loss: RansomwareEngineInputs['lossPerEncryption']): RansomwareEngineInputs => ({ ...REFERENCE_WIZARD_INPUTS, lossPerEncryption: loss });
const withBackups = (inputs: RansomwareEngineInputs, strengthRung: 'L0' | 'L1' | 'L2' | 'L3', coverageBucket: 'L0' | 'L1' | 'L2' | 'L3'): RansomwareEngineInputs => ({
  ...inputs,
  controls: [...inputs.controls, { id: 'BKP', strengthRung, coverageBucket, prevents: [] }],
});
const aleMean = (inputs: RansomwareEngineInputs, config: RansomwareEngineConfig, seed = 'bkp') => runRansomwareEngine(inputs, config, { worlds: 300, seed }).ale.mean;

describe('recoveryFromBackups', () => {
  it('moves nothing when the departure is off, whatever BKP and the downtime tags hold', () => {
    const run = (inputs: RansomwareEngineInputs) => runRansomwareEngine(inputs, REFERENCE_CONFIG, { worlds: 300, seed: 'off' });
    const plain = run(withLoss(untagged));
    const declared = run(withBackups(withLoss(tagged), 'L2', 'L3'));
    expect(declared.ale).toEqual(plain.ale);
    expect(declared.magnitude).toEqual(plain.magnitude);
    expect(declared.annualLoss).toEqual(plain.annualLoss);
    const others = (levers: typeof plain.levers) => levers.filter((lever) => lever.controlExternalId !== 'BKP');
    expect(others(declared.levers)).toEqual(others(plain.levers));
    expect(declared.levers.filter((lever) => lever.controlExternalId === 'BKP').every((lever) => lever.aleReductionMean === 0)).toBe(true);
  });

  it('multiplies the downtime part of an encryption by the L0 restored share and the ratio when BKP is absent, containment untouched', () => {
    const config = withRecovery(on, 0.2, 3);
    const inputs = withLoss(tagged);
    const worlds = drawWorlds(inputs, config, 50, 'hand');
    const factor = 0.2 + 0.8 * 3;
    const point = pointAt(worlds, 0, 1);
    expect(point.magnitude).toBeCloseTo(1_000_000, 6);
    expect(point.encryptedMagnitude).toBeCloseTo(600_000 + 400_000 * factor, 6);
    const evaluation = evaluateAtPoint(point, inputs, config);
    for (const line of evaluation.classes.flatMap((entry) => entry.lines)) {
      expect(line.loss).toBeCloseTo(line.attempts * (line.encrypted * point.encryptedMagnitude + line.containment * 0.15 * point.magnitude), 6);
    }
    const handPoint: RansomwarePoint = { ...REFERENCE_WIZARD_POINT, encryptedMagnitude: 600_000 + 400_000 * factor };
    const off = evaluateAtPoint(REFERENCE_WIZARD_POINT, inputs, config);
    const lifted = evaluateAtPoint(handPoint, inputs, config);
    expect(lifted.attempts).toBe(off.attempts);
    expect(lifted.lef).toBe(off.lef);
    expect(lifted.ale).toBeGreaterThan(off.ale);
  });

  it('leaves attempts and frequency where they are', () => {
    const inputs = withLoss(tagged);
    const base = runRansomwareEngine(inputs, REFERENCE_CONFIG, { worlds: 300, seed: 'freq' });
    const lifted = runRansomwareEngine(inputs, on, { worlds: 300, seed: 'freq' });
    expect(lifted.lef).toEqual(base.lef);
    expect(lifted.successPerAttempt).toEqual(base.successPerAttempt);
    expect(lifted.outcomes).toEqual(base.outcomes);
    expect(lifted.ale.mean).toBeGreaterThan(base.ale.mean);
  });

  it('prices the encryption as without the departure when everything restores', () => {
    const inputs = withLoss(tagged);
    const restored = runRansomwareEngine(inputs, withRecovery(on, 1, 3), { worlds: 300, seed: 'one' });
    const base = runRansomwareEngine(inputs, REFERENCE_CONFIG, { worlds: 300, seed: 'one' });
    expect(restored.ale).toEqual(base.ale);
  });

  it('lowers the mean loss when BKP rises from absent to L2 at complete coverage, with a positive strength lever', () => {
    const absent = aleMean(withLoss(tagged), on);
    expect(aleMean(withBackups(withLoss(tagged), 'L2', 'L3'), on)).toBeLessThan(absent);
    const result = runRansomwareEngine(withBackups(withLoss(tagged), 'L1', 'L3'), on, { worlds: 300, seed: 'bkp' });
    const lever = result.levers.find((candidate) => candidate.controlExternalId === 'BKP' && candidate.dimension === 'strength');
    expect(lever?.aleReductionMean).toBeGreaterThan(0);
  });

  it('changes nothing when no loss driver is a downtime one', () => {
    expect(runRansomwareEngine(withLoss(untagged), on, { worlds: 300, seed: 'none' }).ale)
      .toEqual(runRansomwareEngine(withLoss(untagged), REFERENCE_CONFIG, { worlds: 300, seed: 'none' }).ale);
  });

  it('never lets BKP prevent a step technique', () => {
    const config: RansomwareEngineConfig = { ...on, departures: { ...on.departures, stepsFromEdges: true } };
    const point: RansomwarePoint = { ...REFERENCE_WIZARD_POINT, strength: { ...REFERENCE_WIZARD_POINT.strength, BKP: 0.9 }, coverage: { ...REFERENCE_WIZARD_POINT.coverage, BKP: 1 } };
    const bare = evaluateAtPoint(point, REFERENCE_WIZARD_INPUTS, config);
    const guarded = evaluateAtPoint(point, {
      ...REFERENCE_WIZARD_INPUTS,
      controls: [...REFERENCE_WIZARD_INPUTS.controls, { id: 'BKP', strengthRung: 'L2', coverageBucket: 'L3', prevents: ['encrypt-a'] }],
    }, config);
    expect(guarded).toEqual(bare);
    expect(guarded.classes.flatMap((entry) => entry.lines).flatMap((line) => line.applied).some((applied) => applied.controlId === 'BKP')).toBe(false);
  });
});

describe('recovery constants', () => {
  const { backupRestoredShare, unrestoredDowntimeRatio } = RANSOMWARE_CONSTANTS;
  const cells = [...Object.values(backupRestoredShare.value), unrestoredDowntimeRatio.value];

  it('keeps each range ordered and keyed on BKP', () => {
    for (const { range, sourceKey } of cells) {
      expect(range.min).toBeLessThanOrEqual(range.likely);
      expect(range.likely).toBeLessThanOrEqual(range.max);
      expect(sourceKey).toMatch(/^BKP\//);
    }
  });

  it('restores more at each rung', () => {
    const { L0, L1, L2, L3 } = backupRestoredShare.value;
    expect(L0.range.likely).toBeLessThan(L1.range.likely);
    expect(L1.range.likely).toBeLessThan(L2.range.likely);
    expect(L2.range.likely).toBeLessThan(L3.range.likely);
  });

  it('names both constants as judgments', () => {
    expect(backupRestoredShare.kind).toBe('judgment');
    expect(unrestoredDowntimeRatio.kind).toBe('judgment');
  });
});
