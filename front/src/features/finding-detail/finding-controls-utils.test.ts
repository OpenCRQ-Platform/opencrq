import { describe, expect, it } from 'vitest';
import type { DeclaredControl } from './finding-controls-utils';
import { controlScoreReading, controlsStandingOnFinding, targetDrawerControlId } from './finding-controls-utils';

const control = (externalId: string, overrides: Partial<DeclaredControl> = {}): DeclaredControl => ({
  capabilityId: `id-${externalId}`,
  externalId,
  name: externalId,
  strengthRung: 'L1',
  coverageBucket: 'L1',
  protectsAssetFamily: true,
  scoredHere: true,
  standsOn: [],
  knockedDownHere: false,
  ...overrides,
});

const CONTROL = { id: 'control', externalId: 'DIT', name: 'Data in Transit Encryption' };
const LAYER = { id: 'layer', externalId: 'DIT-PQC', name: 'Post-quantum key exchange' };

describe('controlsStandingOnFinding', () => {
  it('should keep the controls protecting the asset family, strongest first', () => {
    const controls = controlsStandingOnFinding([
      control('NDR', { strengthRung: 'L1' }),
      control('NGFW', { strengthRung: 'L3' }),
      control('WAF', { strengthRung: 'L3', protectsAssetFamily: false }),
      control('EDR', { strengthRung: 'L2' }),
    ]);

    expect(controls.map((entry) => entry.externalId)).toEqual(['NGFW', 'EDR', 'NDR']);
  });

  it('should list nothing when the breakdown has no mitigations column', () => {
    expect(controlsStandingOnFinding(null)).toEqual([]);
  });
});

describe('controlScoreReading', () => {
  it('should read a credited control as counted', () => {
    expect(controlScoreReading({ scoredHere: true, knockedDownHere: false })).toBe('counted');
  });

  it('should read a credited control a test struck down as struck down', () => {
    expect(controlScoreReading({ scoredHere: true, knockedDownHere: true })).toBe('struck-down');
  });

  it('should read a control the engine never credits as earning nothing, whatever a test said', () => {
    expect(controlScoreReading({ scoredHere: false, knockedDownHere: true })).toBe('earns-nothing');
  });
});

describe('targetDrawerControlId', () => {
  it('should open a layer on its control', () => {
    expect(targetDrawerControlId({ capability: LAYER, control: CONTROL }, new Set(['control', 'layer']))).toBe('control');
  });

  it('should open a layer on its own entry when the asset lists the layer and not its control', () => {
    expect(targetDrawerControlId({ capability: LAYER, control: CONTROL }, new Set(['layer']))).toBe('layer');
  });

  it('should open a control on itself', () => {
    expect(targetDrawerControlId({ capability: CONTROL, control: null }, new Set(['control']))).toBe('control');
  });

  it('should open nothing when the asset lists neither', () => {
    expect(targetDrawerControlId({ capability: LAYER, control: CONTROL }, new Set())).toBeNull();
  });
});
