import { describe, expect, it } from 'vitest';
import type { ProtectingControl } from './protected-by-utils';
import {
  coverageCellsFilled,
  fleetTotal,
  matchesProtectedByFilter,
  resultCounts,
  resultLineFindingType,
  sourceCounts,
  splitProtectingControls,
  strengthCellsFilled,
  testedTechniqueIds,
} from './protected-by-utils';

const NEVER = { prevention: null, detection: null, lastRunAt: null };

const technique = (
  externalId: string,
  here: ProtectingControl['standsOn'][number]['here'],
  fleet: Omit<ProtectingControl['standsOn'][number]['fleet'], 'assetCount'>,
  assetCount = 1,
): ProtectingControl['standsOn'][number] => ({
  mitreTechniqueId: externalId,
  externalId,
  name: null,
  onAsset: true,
  here,
  fleet: { ...fleet, assetCount },
});

const control = (overrides: Partial<ProtectingControl>): ProtectingControl => ({
  capabilityId: overrides.externalId ?? 'X',
  externalId: 'X',
  name: 'Control',
  strengthRung: 'L0',
  coverageBucket: 'L0',
  strengthSource: 'tenant',
  coverageSource: 'tenant',
  tenantStrengthRung: null,
  tenantCoverageBucket: null,
  assessed: false,
  protectsAssetCategory: true,
  testable: false,
  assetTechniqueCount: 1,
  testedHere: null,
  standsOn: [],
  result: 'untested',
  compliance: null,
  defectCount: 0,
  lastResultAt: null,
  sources: [],
  results: [],
  findingCount: 0,
  ...overrides,
});

const assessed = (externalId: string, strengthRung: ProtectingControl['strengthRung'], assetTechniqueCount: number) =>
  control({ externalId, strengthRung, coverageBucket: 'L2', assessed: true, assetTechniqueCount });

describe('splitProtectingControls', () => {
  it('ranks by effectiveness, then by technique count, the unassessed controls last', () => {
    const { protecting } = splitProtectingControls([
      control({ externalId: 'APPH', assetTechniqueCount: 1 }),
      assessed('WAF', 'L2', 2),
      control({ externalId: 'DDOS', assetTechniqueCount: 4 }),
      assessed('IDP', 'L3', 12),
      assessed('PAM', 'L2', 9),
      control({ externalId: 'ZTNA', assetTechniqueCount: 1 }),
    ]);

    expect(protecting.map((row) => row.externalId)).toEqual(['IDP', 'PAM', 'WAF', 'DDOS', 'APPH', 'ZTNA']);
  });

  it('sets apart the controls that protect another category', () => {
    const { protecting, testedOutside } = splitProtectingControls([
      assessed('IDP', 'L2', 9),
      control({ externalId: 'EDR', protectsAssetCategory: false }),
    ]);

    expect(protecting.map((row) => row.id)).toEqual(['IDP']);
    expect(testedOutside.map((row) => row.id)).toEqual(['EDR']);
  });
});

describe('level cells', () => {
  it('fills none of the three cells for the absent rung and all of them for the top one', () => {
    expect([strengthCellsFilled('L0'), strengthCellsFilled('L2'), strengthCellsFilled('L3')]).toEqual([0, 2, 3]);
    expect([coverageCellsFilled('L0'), coverageCellsFilled('L2'), coverageCellsFilled('L3')]).toEqual([0, 2, 3]);
  });
});

describe('fleetTotal', () => {
  it('adds up each function across the techniques a run reached in the fleet', () => {
    const total = fleetTotal(control({
      standsOn: [
        technique('T1078', NEVER, { prevention: { held: 0, total: 1 }, detection: null, lastRunAt: null }),
        technique('T1110', NEVER, { prevention: { held: 2, total: 2 }, detection: { held: 1, total: 1 }, lastRunAt: null }, 2),
        technique('T1550', NEVER, NEVER, 0),
      ],
    }));

    expect(total).toEqual({
      verdicts: { prevention: { held: 2, total: 3 }, detection: { held: 1, total: 1 } },
      techniqueCount: 2,
    });
  });

  it('reads no verdict when nothing ran anywhere', () => {
    expect(fleetTotal(control({ standsOn: [technique('T1550', NEVER, NEVER, 0)] }))).toEqual({
      verdicts: { prevention: null, detection: null },
      techniqueCount: 0,
    });
  });
});

describe('filters', () => {
  const failedByOpenaev = control({ externalId: 'DIT', result: 'failed', sources: ['openaev'] });
  const passedByDefender = control({ externalId: 'PATCH', result: 'passed', sources: ['microsoft_graph', 'openaev'] });
  const untested = control({ externalId: 'IDP' });

  it('keeps the controls of the result and the connector chosen', () => {
    const controls = [failedByOpenaev, passedByDefender, untested];
    const kept = (filter: Parameters<typeof matchesProtectedByFilter>[1]) =>
      controls.filter((entry) => matchesProtectedByFilter(entry, filter)).map((entry) => entry.externalId);

    expect(kept({})).toEqual(['DIT', 'PATCH', 'IDP']);
    expect(kept({ result: 'untested' })).toEqual(['IDP']);
    expect(kept({ source: 'openaev' })).toEqual(['DIT', 'PATCH']);
    expect(kept({ result: 'passed', source: 'openaev' })).toEqual(['PATCH']);
  });

  it('counts the controls per result, and per connector the most read first', () => {
    const controls = [failedByOpenaev, passedByDefender, untested];

    expect(resultCounts(controls)).toEqual({ failed: 1, passed: 1, untested: 1 });
    expect(sourceCounts(controls)).toEqual([{ source: 'openaev', count: 2 }, { source: 'microsoft_graph', count: 1 }]);
  });
});

describe('testedTechniqueIds', () => {
  it('names only the techniques a run reached on the asset', () => {
    const fleet = { ...NEVER, assetCount: 0 };
    expect(testedTechniqueIds(control({
      standsOn: [
        { mitreTechniqueId: 'a', externalId: 'T1003', name: null, onAsset: false, here: { prevention: { held: 1, total: 1 }, detection: null, lastRunAt: null }, fleet },
        { mitreTechniqueId: 'b', externalId: 'T1190', name: null, onAsset: true, here: NEVER, fleet },
      ],
    }))).toEqual(['T1003']);
  });
});

describe('resultLineFindingType', () => {
  it('types a defect as a misconfiguration, a check and the simulated attacks as expectations', () => {
    expect(resultLineFindingType('defect')).toBe('misconfiguration');
    expect(resultLineFindingType('check')).toBe('compliance_check');
    expect(resultLineFindingType('simulated-attacks')).toBe('attack_simulation');
  });
});
