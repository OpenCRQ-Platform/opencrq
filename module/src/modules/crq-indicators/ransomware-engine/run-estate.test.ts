import { describe, expect, it } from 'vitest';
import type { RansomwareEngineInputs } from './types';
import { declaredAssetCount, techniqueCoverage } from './run-estate';

const inputs = (overrides: Partial<RansomwareEngineInputs>): RansomwareEngineInputs => ({
  attemptsPerYear: { min: 0, likely: 0, max: 0 },
  lossPerEncryption: [],
  people: null,
  exposedTargets: [],
  controls: [],
  techniqueUses: {},
  stepTechniques: { rights: [], reach: [], encrypt: [] },
  stateShare: { min: 0, likely: 0, max: 0 },
  ...overrides,
});

describe('declaredAssetCount', () => {
  it('adds the middle of every declared range, rounded once', () => {
    expect(declaredAssetCount([
      { kind: 'servers', low: 10, high: 20, internetFacing: true },
      { kind: 'workstations', low: 100, high: 101, internetFacing: null },
    ])).toBe(15 + 101);
  });

  it('is zero for an estate that declares nothing', () => {
    expect(declaredAssetCount([])).toBe(0);
  });
});

describe('techniqueCoverage', () => {
  it('counts the distinct techniques the attackers can play, and those a control can prevent', () => {
    const coverage = techniqueCoverage(inputs({
      techniqueUses: { T1190: 2, T1566: 1, T1078: 0 },
      stepTechniques: {
        rights: [{ techniqueId: 'T1068', weight: 1 }, { techniqueId: 'T1003', weight: 0.5 }],
        reach: [{ techniqueId: 'T1021', weight: 1 }],
        encrypt: [{ techniqueId: 'T1486', weight: 1 }, { techniqueId: 'T1003', weight: 0.5 }],
      },
      controls: [
        { id: 'EDR', strengthRung: 'L2', coverageBucket: 'L2', prevents: ['T1190', 'T1068', 'T9999'] },
        { id: 'IDP', strengthRung: 'L1', coverageBucket: 'L1', prevents: ['T1003', 'T1190'] },
      ],
    }));
    expect(coverage).toEqual({ techniqueCount: 6, coveredTechniqueCount: 3 });
  });

  it('covers nothing when no control prevents any of them', () => {
    expect(techniqueCoverage(inputs({ techniqueUses: { T1190: 1 } }))).toEqual({ techniqueCount: 1, coveredTechniqueCount: 0 });
  });
});
