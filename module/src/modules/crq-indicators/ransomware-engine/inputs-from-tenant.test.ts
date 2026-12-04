import { describe, expect, it } from 'vitest';
import type { RansomwareTenantSource } from './inputs-from-tenant';
import { REFERENCE_CONFIG } from './constants';
import { ransomwareInputsFromTenant, ransomwarePlanUpgradesOf } from './inputs-from-tenant';
import { REFERENCE_WIZARD_INPUTS } from './reference-fixture';
import { runRansomwareEngine } from './run';

const source = (overrides: Partial<RansomwareTenantSource> = {}): RansomwareTenantSource => ({
  tef: { min: 0.04, likely: 0.085, max: 0.18 },
  lossDrivers: [{ min: 1_000_000, likely: 1_000_000, max: 1_000_000 }],
  declaredEstate: [
    { kind: 'people', low: 251, high: 1000, internetFacing: null },
    { kind: 'servers', low: 11, high: 50, internetFacing: true },
  ],
  controls: [],
  mixtureGroups: [],
  tacticsByTechnique: new Map(),
  ...overrides,
});

const inputsOf = (overrides?: Partial<RansomwareTenantSource>) => {
  const inputs = ransomwareInputsFromTenant(source(overrides));
  if ('skipped' in inputs) {
    throw new Error('expected inputs');
  }
  return inputs;
};

describe('ransomwareInputsFromTenant', () => {
  it('reads the people and the exposed targets from the declared estate', () => {
    const inputs = inputsOf();
    expect(inputs.people).toEqual({ low: 251, high: 1000 });
    expect(inputs.exposedTargets).toEqual(['remote-access', 'exposed-servers']);
    expect(inputs.attemptsPerYear).toEqual({ min: 0.04, likely: 0.085, max: 0.18 });
    expect(inputs.lossPerEncryption).toEqual([{ min: 1_000_000, likely: 1_000_000, max: 1_000_000 }]);
  });

  it('falls back to the workstations when no people are declared, and to none otherwise', () => {
    expect(inputsOf({ declaredEstate: [{ kind: 'workstations', low: 11, high: 50, internetFacing: null }] }).people).toEqual({ low: 11, high: 50 });
    expect(inputsOf({ declaredEstate: [{ kind: 'servers', low: 1, high: 10, internetFacing: false }] }).people).toBeNull();
  });

  it('exposes the targets of the exposable kinds declared internet facing', () => {
    const inputs = inputsOf({
      declaredEstate: [
        { kind: 'servers', low: 1, high: 10, internetFacing: true },
        { kind: 'web_applications', low: 1, high: 10, internetFacing: true },
        { kind: 'cloud_resources', low: 1, high: 10, internetFacing: false },
        { kind: 'workstations', low: 1, high: 10, internetFacing: true },
      ],
    });
    expect(inputs.exposedTargets).toEqual(['remote-access', 'exposed-web-apps', 'exposed-servers']);
    expect(inputsOf({ declaredEstate: [{ kind: 'network_devices', low: 1, high: 2, internetFacing: true }] }).exposedTargets).toEqual(['remote-access']);
    expect(inputsOf({ declaredEstate: [{ kind: 'servers', low: 1, high: 2, internetFacing: false }] }).exposedTargets).toEqual([]);
  });

  it('hands a control its rungs and the techniques it prevents, folded to the parent technique', () => {
    const inputs = inputsOf({
      controls: [{ capabilityExternalId: 'IDP', strengthRung: 'L2', coverageBucket: 'L1', preventTechniqueExternalIds: ['T1021.001', 'T1550'] }],
    });
    expect(inputs.controls).toEqual([{ id: 'IDP', strengthRung: 'L2', coverageBucket: 'L1', prevents: ['T1021', 'T1550'] }]);
  });

  it('counts the groups of the mixture by initial access technique, sub-techniques folded', () => {
    const inputs = inputsOf({
      mixtureGroups: [
        { share: 0.5, actorClass: 'ransomware_operator', techniqueExternalIds: ['T1190', 'T1078', 'T1486'] },
        { share: 0.3, actorClass: 'opportunistic_crime', techniqueExternalIds: ['T1566.001', 'T1190'] },
        { share: 0.2, actorClass: 'state_sponsored', techniqueExternalIds: ['T1078.002', 'T1133'] },
      ],
    });
    expect(inputs.techniqueUses).toEqual({ T1190: 2, T1078: 2, T1566: 1, T1133: 1 });
  });

  it('widens the weighted share of state-sponsored groups into a range', () => {
    const inputs = inputsOf({
      mixtureGroups: [
        { share: 3, actorClass: 'ransomware_operator', techniqueExternalIds: [] },
        { share: 1, actorClass: 'state_sponsored', techniqueExternalIds: [] },
      ],
    });
    expect(inputs.stateShare.likely).toBeCloseTo(0.25, 12);
    expect(inputs.stateShare.min).toBeLessThan(0.25);
    expect(inputs.stateShare.max).toBeGreaterThan(0.25);
    expect(inputs.stateShare.max).toBeLessThanOrEqual(1);
  });

  it('keeps a share range of zero when no group is state-sponsored or none is admitted', () => {
    expect(inputsOf().stateShare).toEqual({ min: 0, likely: 0, max: 0 });
  });

  it('puts each non initial access technique of the repertoires on the step of its tactic, weighted by the groups playing it', () => {
    const inputs = inputsOf({
      mixtureGroups: [
        { share: 0.6, actorClass: 'ransomware_operator', techniqueExternalIds: ['T1190', 'T1068', 'T1021.001', 'T1486'] },
        { share: 0.4, actorClass: 'ransomware_operator', techniqueExternalIds: ['T1068', 'T1003'] },
      ],
      tacticsByTechnique: new Map([
        ['T1068', ['TA0004']],
        ['T1003', ['TA0006']],
        ['T1021', ['TA0008']],
        ['T1486', ['TA0040']],
        ['T1190', ['TA0001']],
      ]),
    });
    expect(inputs.stepTechniques.rights).toEqual([{ techniqueId: 'T1068', weight: 1 }, { techniqueId: 'T1003', weight: 0.4 }]);
    expect(inputs.stepTechniques.reach).toEqual([{ techniqueId: 'T1021', weight: 0.6 }]);
    expect(inputs.stepTechniques.encrypt).toEqual([{ techniqueId: 'T1486', weight: 0.6 }]);
  });

  it('leaves out an initial access technique even where it also serves a later tactic', () => {
    const inputs = inputsOf({
      mixtureGroups: [{ share: 1, actorClass: 'default', techniqueExternalIds: ['T1078'] }],
      tacticsByTechnique: new Map([['T1078', ['TA0001', 'TA0004']]]),
    });
    expect(inputs.stepTechniques.rights).toEqual([]);
  });

  it('keeps inputs when the scenario has no frequency or no loss driver, so that the run is unpriced', () => {
    expect(inputsOf({ tef: null }).attemptsPerYear).toEqual({ min: 0, likely: 0, max: 0 });
    expect(inputsOf({ lossDrivers: [] }).lossPerEncryption).toEqual([]);
  });

  it('skips a tenant that declares no estate', () => {
    expect(ransomwareInputsFromTenant(source({ declaredEstate: [] }))).toEqual({ skipped: 'no-declared-estate' });
  });

  it('reads the reference model wizard estate as the fixture does', () => {
    const inputs = inputsOf({
      mixtureGroups: [],
      controls: REFERENCE_WIZARD_INPUTS.controls.map((control) => ({
        capabilityExternalId: control.id, strengthRung: control.strengthRung, coverageBucket: control.coverageBucket, preventTechniqueExternalIds: [],
      })),
    });
    expect(inputs.people).toEqual(REFERENCE_WIZARD_INPUTS.people);
    expect(inputs.exposedTargets.length > 0).toBe(REFERENCE_WIZARD_INPUTS.exposedTargets.length > 0);
    expect(runRansomwareEngine(inputs, REFERENCE_CONFIG, { worlds: 50, seed: 'x' }).ale.mean).toBeGreaterThanOrEqual(0);
  });
});

describe('ransomwarePlanUpgradesOf', () => {
  const controls = [{ controlId: 'uuid-edr', capabilityExternalId: 'EDR', strengthRung: 'L1', coverageBucket: 'L2', preventTechniqueExternalIds: [] }] as const;

  it('names the control by its external id and keeps the axis a move leaves open', () => {
    expect(ransomwarePlanUpgradesOf([{ controlId: 'uuid-edr', targetStrengthRung: 'L3', targetCoverageBucket: null }], controls))
      .toEqual([{ controlExternalId: 'EDR', strengthRung: 'L3', coverageBucket: 'L2' }]);
  });

  it('drops a move on a control the run does not read', () => {
    expect(ransomwarePlanUpgradesOf([{ controlId: 'other', targetStrengthRung: 'L3', targetCoverageBucket: 'L3' }], controls)).toEqual([]);
  });
});
