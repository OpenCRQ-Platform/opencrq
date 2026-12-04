import { describe, expect, it } from 'vitest';
import type { RansomwareEngineInputs } from './types';
import { POC_CONFIG, RANSOMWARE_CONTROL_IDS, REFERENCE_CONFIG } from './constants';
import { attemptScaleOf, evaluateAtPoint } from './evaluate';
import { priceLevers, pricePlan } from './levers';
import { REFERENCE_WIZARD_INPUTS } from './reference-fixture';
import { drawWorlds, pointAt } from './worlds';

const SIZE = 2000;

const baselineOf = (inputs: RansomwareEngineInputs, config: typeof REFERENCE_CONFIG, seed: string) => {
  const worlds = drawWorlds(inputs, config, SIZE, seed);
  const scale = attemptScaleOf(inputs, config);
  const baseline = new Float64Array(SIZE);
  for (let world = 0; world < SIZE; world += 1) {
    baseline[world] = evaluateAtPoint(pointAt(worlds, world, scale), inputs, config).ale;
  }
  return { worlds, baseline };
};

const keyOf = (lever: { controlExternalId: string, dimension: string }): string => `${lever.controlExternalId}:${lever.dimension}`;

describe('priceLevers', () => {
  const { worlds, baseline } = baselineOf(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, 'levers');
  const levers = priceLevers(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, worlds, baseline);

  it('never reduces the loss by a negative amount', () => {
    expect(levers.length).toBeGreaterThan(0);
    for (const lever of levers) {
      expect(lever.aleReductionMean, keyOf(lever)).toBeGreaterThanOrEqual(0);
      expect(lever.aleReductionP10, keyOf(lever)).toBeGreaterThanOrEqual(0);
      expect(lever.aleReductionP90, keyOf(lever)).toBeGreaterThanOrEqual(0);
    }
  });

  it('offers a strength and a coverage lever to a declared control, and a deploy lever to an absent one', () => {
    const keys = levers.map(keyOf);
    expect(keys).toContain('EDR:strength');
    expect(keys).toContain('EDR:coverage');
    expect(keys).toContain('ZTNA:deploy');
    expect(keys).not.toContain('ZTNA:strength');
    expect(keys).not.toContain('EDR:deploy');
  });

  it('offers nothing in a dimension already at its top', () => {
    const keys = levers.map(keyOf);
    expect(keys).not.toContain('PAM:coverage');
    expect(keys).not.toContain('SEG:coverage');
    expect(keys).not.toContain('NGFW:coverage');
  });

  it('only offers levers of the controls the engine reads', () => {
    for (const lever of levers) {
      expect(RANSOMWARE_CONTROL_IDS).toContain(lever.controlExternalId);
    }
  });

  it('reads the rungs a lever moves between', () => {
    const edr = levers.find((lever) => keyOf(lever) === 'EDR:strength');
    expect(edr).toMatchObject({ currentStrength: 'L2', upgradedStrength: 'L3', currentCoverage: 'L2', upgradedCoverage: 'L2' });
    const deploy = levers.find((lever) => keyOf(lever) === 'ZTNA:deploy');
    expect(deploy).toMatchObject({ currentStrength: 'L0', upgradedStrength: 'L1', currentCoverage: 'L0', upgradedCoverage: 'L1' });
  });

  it('gives exactly zero, with a reason, to a control that stops nothing the attackers play', () => {
    const ztna = levers.find((lever) => keyOf(lever) === 'ZTNA:deploy');
    expect(ztna?.aleReductionMean).toBe(0);
    expect(ztna?.aleReductionP10).toBe(0);
    expect(ztna?.aleReductionP90).toBe(0);
    expect(ztna?.zeroReason).toBe('actor-repertoire');
    expect(levers.find((lever) => keyOf(lever) === 'EDR:strength')?.zeroReason).toBeNull();
  });

  it('ranks the same three first levers for two seeds', () => {
    const other = baselineOf(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, 'another');
    const otherLevers = priceLevers(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, other.worlds, other.baseline);
    expect(otherLevers.slice(0, 3).map(keyOf)).toEqual(levers.slice(0, 3).map(keyOf));
  });

  it('lists the levers from the largest reduction down', () => {
    const means = levers.map((lever) => lever.aleReductionMean);
    expect(means).toEqual([...means].sort((a, b) => b - a));
  });

  it('prices a deployed ZTNA against a remote service the proof of concept plays', () => {
    const remote: RansomwareEngineInputs = { ...REFERENCE_WIZARD_INPUTS, techniqueUses: { T1190: 13, T1133: 13, T1078: 24, T1566: 16, T1199: 3 } };
    const poc = baselineOf(remote, POC_CONFIG, 'poc');
    const pocLevers = priceLevers(remote, POC_CONFIG, poc.worlds, poc.baseline);
    const ztna = pocLevers.find((lever) => keyOf(lever) === 'ZTNA:deploy');
    expect(ztna?.aleReductionMean).toBeGreaterThan(0);
    expect(ztna?.zeroReason).toBeNull();
  });
});

describe('the PATCH levers', () => {
  const patched: RansomwareEngineInputs = {
    ...REFERENCE_WIZARD_INPUTS,
    controls: [...REFERENCE_WIZARD_INPUTS.controls, { id: 'PATCH', strengthRung: 'L1', coverageBucket: 'L1', prevents: [] }],
  };
  const { worlds, baseline } = baselineOf(patched, REFERENCE_CONFIG, 'patch');
  const levers = priceLevers(patched, REFERENCE_CONFIG, worlds, baseline);

  it('prices a strength and a coverage lever through the remediation time', () => {
    for (const key of ['PATCH:strength', 'PATCH:coverage']) {
      const lever = levers.find((candidate) => keyOf(candidate) === key);
      expect(lever?.aleReductionMean, key).toBeGreaterThan(0);
      expect(lever?.zeroReason, key).toBeNull();
    }
  });

  it('prices a deploy lever when PATCH is not declared', () => {
    const bare = baselineOf(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, 'patch');
    const deploy = priceLevers(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, bare.worlds, bare.baseline).find((candidate) => keyOf(candidate) === 'PATCH:deploy');
    expect(deploy?.aleReductionMean).toBeGreaterThan(0);
  });
});

describe('pricePlan', () => {
  const { worlds, baseline } = baselineOf(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, 'plan');
  const levers = priceLevers(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, worlds, baseline);
  const lever = (key: string) => {
    const found = levers.find((candidate) => keyOf(candidate) === key);
    if (found === undefined) {
      throw new Error(key);
    }
    return found;
  };

  it('reduces nothing for an empty plan', () => {
    expect(pricePlan(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, worlds, baseline, [])).toEqual({ aleReductionMean: 0, aleReductionP10: 0, aleReductionP90: 0 });
  });

  it('gives back the lever of a plan with one upgrade', () => {
    const plan = pricePlan(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, worlds, baseline, [{ controlExternalId: 'EDR', strengthRung: 'L3', coverageBucket: 'L2' }]);
    const edr = lever('EDR:strength');
    expect(plan.aleReductionMean).toBe(edr.aleReductionMean);
    expect(plan.aleReductionP10).toBe(edr.aleReductionP10);
    expect(plan.aleReductionP90).toBe(edr.aleReductionP90);
  });

  it('reduces at least as much with two upgrades as with the stronger of them', () => {
    const plan = pricePlan(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, worlds, baseline, [
      { controlExternalId: 'EDR', strengthRung: 'L3', coverageBucket: 'L2' },
      { controlExternalId: 'IDP', strengthRung: 'L2', coverageBucket: 'L2' },
    ]);
    expect(plan.aleReductionMean).toBeGreaterThanOrEqual(Math.max(lever('EDR:strength').aleReductionMean, lever('IDP:coverage').aleReductionMean));
  });

  it('ignores an upgrade to the rung the control is at or below', () => {
    const plan = pricePlan(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, worlds, baseline, [{ controlExternalId: 'EDR', strengthRung: 'L2', coverageBucket: 'L1' }]);
    expect(plan.aleReductionMean).toBe(0);
  });

  it('leaves the columns of the controls it does not raise as they were', () => {
    const before = Object.fromEntries(Object.entries(worlds.strength).map(([id, column]) => [id, Float64Array.from(column)]));
    const coverageBefore = Object.fromEntries(Object.entries(worlds.coverage).map(([id, column]) => [id, Float64Array.from(column)]));
    const plan = pricePlan(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, worlds, baseline, [{ controlExternalId: 'EDR', strengthRung: 'L3', coverageBucket: 'L2' }]);
    expect(plan.aleReductionMean).toBeGreaterThan(0);
    for (const id of Object.keys(before)) {
      expect(worlds.strength[id]).toEqual(before[id]);
      expect(worlds.coverage[id]).toEqual(coverageBefore[id]);
    }
  });
});
