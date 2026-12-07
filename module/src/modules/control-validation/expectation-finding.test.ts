import { describe, expect, it } from 'vitest';
import type { EffectiveEdge } from '../controls/capability/effective-coverage';
import type { ExpectationFindingInput, TestExpectationRow } from './expectation-finding';
import { readExpectationFinding } from './expectation-finding';

const FINDING = 'evidence-prevention';
const T1059 = 'technique-t1059';
const T1059_001 = 'technique-t1059-001';
const CAP_EDR = 'capability-edr';
const CAP_AV = 'capability-av';

const NOW = new Date('2026-12-06T12:00:00Z');
const CONTEXT = { policy: { measuredValidityDays: 30 }, now: NOW };

const edge = (capabilityId: string, techniqueId: string, fn: EffectiveEdge['function'] = 'prevent'): EffectiveEdge => ({
  capabilityId,
  techniqueId,
  function: fn,
  source: 'catalogue',
  state: 'recommended',
});

const row = (overrides: Partial<TestExpectationRow>): TestExpectationRow => ({
  evidenceId: FINDING,
  expectationType: 'prevention',
  securityPlatformType: 'EDR',
  evaluatedAt: new Date('2026-12-05T12:00:00Z'),
  runVerdict: 'applicable',
  runAt: new Date('2026-12-05T12:00:00Z'),
  ...overrides,
});

const input = (overrides: Partial<ExpectationFindingInput>): ExpectationFindingInput => ({
  finding: { evidenceId: FINDING, mitreTechniqueId: T1059_001, parentTechniqueId: T1059 },
  expectations: [row({})],
  fleet: [],
  edges: [edge(CAP_EDR, T1059)],
  platformControls: [{ platformTypeKey: 'EDR', capabilityId: CAP_EDR }],
  capabilities: [
    { id: CAP_EDR, externalId: 'EDR', name: 'Endpoint Detection and Response' },
    { id: CAP_AV, externalId: 'AV', name: 'Antivirus' },
  ],
  otherAffectedAssetCount: 3,
  ...overrides,
});

describe('readExpectationFinding', () => {
  it('should list the test\'s expectations prevention first, mark the finding\'s own and read each family\'s estate tally', () => {
    const reading = readExpectationFinding(input({
      expectations: [
        row({ evidenceId: 'evidence-detection', expectationType: 'detection', runVerdict: 'dismissed' }),
        row({}),
      ],
      fleet: [
        { expectationType: 'prevention', securityPlatformType: 'EDR', held: 8, total: 12 },
        { expectationType: 'detection', securityPlatformType: 'EDR', held: 11, total: 12 },
        { expectationType: 'prevention', securityPlatformType: 'NDR', held: 1, total: 1 },
      ],
    }), CONTEXT);

    expect(reading.expectations.map(({ evidenceId, current, result, estate }) => ({ evidenceId, current, verdict: result?.verdict, estate }))).toEqual([
      { evidenceId: FINDING, current: true, verdict: 'got_through', estate: { held: 8, total: 12 } },
      { evidenceId: 'evidence-detection', current: false, verdict: 'held', estate: { held: 11, total: 12 } },
    ]);
    expect(reading.otherAffectedAssetCount).toBe(3);
  });

  it('should read no result and no estate tally where no test has spoken', () => {
    const reading = readExpectationFinding(input({ expectations: [row({ runVerdict: null, runAt: null })] }), CONTEXT);

    expect(reading.expectations[0]).toMatchObject({ result: null, estate: null });
  });

  it('should say a fresh failure lowers the tested efficacy of a control covering the technique through its parent', () => {
    const reading = readExpectationFinding(input({}), CONTEXT);

    expect(reading.controls).toEqual([{ capabilityId: CAP_EDR, externalId: 'EDR', name: 'Endpoint Detection and Response', effect: 'lowers' }]);
  });

  it('should say a fresh pass upholds it, and an expired result or a silent one decides nothing', () => {
    const effectOf = (overrides: Partial<TestExpectationRow>) => readExpectationFinding(input({ expectations: [row(overrides)] }), CONTEXT).controls[0]?.effect;

    expect(effectOf({ runVerdict: 'dismissed' })).toBe('upholds');
    expect(effectOf({ evaluatedAt: new Date('2026-10-01T12:00:00Z'), runAt: new Date('2026-10-01T12:00:00Z') })).toBe('expired');
    expect(effectOf({ runVerdict: null, runAt: null })).toBe('untested');
  });

  it('should list a control the family implements but that does not cover the technique for the expectation\'s function last', () => {
    const reading = readExpectationFinding(input({
      edges: [edge(CAP_EDR, T1059, 'detect'), edge(CAP_AV, T1059_001)],
      platformControls: [{ platformTypeKey: 'EDR', capabilityId: CAP_EDR }, { platformTypeKey: 'EDR', capabilityId: CAP_AV }],
    }), CONTEXT);

    expect(reading.controls.map(({ externalId, effect }) => ({ externalId, effect }))).toEqual([
      { externalId: 'AV', effect: 'lowers' },
      { externalId: 'EDR', effect: 'not_covered' },
    ]);
  });

  it('should read into no control a family the platform mapping does not know, or a result naming no family', () => {
    expect(readExpectationFinding(input({ expectations: [row({ securityPlatformType: 'SIEM' })] }), CONTEXT).controls).toEqual([]);
    expect(readExpectationFinding(input({ expectations: [row({ securityPlatformType: null })] }), CONTEXT).controls).toEqual([]);
  });
});
