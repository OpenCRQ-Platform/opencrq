import { describe, expect, it } from 'vitest';
import type { EffectiveEdge } from '../controls/capability/effective-coverage';
import type {
  ExpectationFindingInput,
  MissingExpectationPlatform,
  SiblingExpectationRow,
  TestExpectationRow,
  UniqueTechniqueFindingInput,
} from './expectation-finding';
import { readExpectationFinding, readTestExpectationResults, readUniqueTechniqueFinding } from './expectation-finding';

const FINDING = 'evidence-prevention';
const T1059 = 'technique-t1059';
const T1059_001 = 'technique-t1059-001';
const CAP_EDR = 'capability-edr';
const CAP_AV = 'capability-av';
const EDR_DEFINITION = 'definition-edr';
const XDR_DEFINITION = 'definition-xdr';
const NDR_DEFINITION = 'definition-ndr';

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
  finding: { evidenceId: FINDING, definitionId: EDR_DEFINITION, mitreTechniqueId: T1059_001, parentTechniqueId: T1059, resultsDisagree: false },
  expectations: [row({})],
  fleet: [],
  edges: [edge(CAP_EDR, T1059)],
  definitionControls: [{ definitionId: EDR_DEFINITION, capabilityId: CAP_EDR }],
  capabilities: [
    { id: CAP_EDR, externalId: 'EDR', name: 'Endpoint Detection and Response' },
    { id: CAP_AV, externalId: 'AV', name: 'Antivirus' },
  ],
  ...overrides,
});

describe('readExpectationFinding', () => {
  it('should list the test\'s expectations prevention first, mark the finding\'s own and read each expectation\'s estate tally', () => {
    const reading = readExpectationFinding(input({
      expectations: [
        row({ evidenceId: 'evidence-detection', expectationType: 'detection', runVerdict: 'dismissed' }),
        row({}),
      ],
      fleet: [
        { expectationType: 'prevention', held: 8, total: 12 },
        { expectationType: 'detection', held: 11, total: 12 },
      ],
    }), CONTEXT);

    expect(reading.expectations.map(({ evidenceId, current, result, estate }) => ({ evidenceId, current, verdict: result?.verdict, estate }))).toEqual([
      { evidenceId: FINDING, current: true, verdict: 'got_through', estate: { held: 8, total: 12 } },
      { evidenceId: 'evidence-detection', current: false, verdict: 'held', estate: { held: 11, total: 12 } },
    ]);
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

  it('should list a control the definition votes for but that does not cover the technique for the expectation\'s function last', () => {
    const reading = readExpectationFinding(input({
      edges: [edge(CAP_EDR, T1059, 'detect'), edge(CAP_AV, T1059_001)],
      definitionControls: [{ definitionId: EDR_DEFINITION, capabilityId: CAP_EDR }, { definitionId: EDR_DEFINITION, capabilityId: CAP_AV }],
    }), CONTEXT);

    expect(reading.controls.map(({ externalId, effect }) => ({ externalId, effect }))).toEqual([
      { externalId: 'AV', effect: 'lowers' },
      { externalId: 'EDR', effect: 'not_covered' },
    ]);
  });

  it('should read into no control a definition the mapping makes vote for none, or a result naming no family', () => {
    expect(readExpectationFinding(input({ definitionControls: [{ definitionId: XDR_DEFINITION, capabilityId: CAP_EDR }] }), CONTEXT).controls).toEqual([]);
    expect(readExpectationFinding(input({ expectations: [row({ securityPlatformType: null })] }), CONTEXT).controls).toEqual([]);
  });

  it('should read the controls from the definition whatever platform ran the test', () => {
    const reading = readExpectationFinding(input({ expectations: [row({ securityPlatformType: 'SIEM' })] }), CONTEXT);

    expect(reading.controls.map(({ externalId }) => externalId)).toEqual(['EDR']);
  });
});

const missing = (overrides: Partial<MissingExpectationPlatform>): MissingExpectationPlatform => ({
  securityPlatformType: 'EDR',
  definitionId: EDR_DEFINITION,
  findings: 4,
  gotThrough: 4,
  freshGotThrough: 4,
  ...overrides,
});

const uniqueInput = (overrides: Partial<UniqueTechniqueFindingInput>): UniqueTechniqueFindingInput => ({
  technique: { mitreTechniqueId: T1059_001, parentTechniqueId: T1059 },
  expectationType: 'prevention',
  tallies: [],
  missingAssets: [],
  platforms: [missing({})],
  edges: [edge(CAP_EDR, T1059)],
  definitionControls: [{ definitionId: EDR_DEFINITION, capabilityId: CAP_EDR }],
  capabilities: [
    { id: CAP_EDR, externalId: 'EDR', name: 'Endpoint Detection and Response' },
    { id: CAP_AV, externalId: 'AV', name: 'Antivirus' },
  ],
  ...overrides,
});

describe('readUniqueTechniqueFinding', () => {
  it('should read both expectations prevention first, the current one marked, a silent one as never tested', () => {
    const reading = readUniqueTechniqueFinding(uniqueInput({
      expectationType: 'detection',
      tallies: [{ expectationType: 'detection', held: 11, total: 12, securityPlatformTypes: ['EDR', 'SIEM'], lastTestAt: NOW }],
      missingAssets: [{ expectationType: 'detection', assetCount: 1 }],
    }));

    expect(reading.expectations).toEqual([
      { expectationType: 'prevention', current: false, estate: null, missingAssetCount: 0, securityPlatformTypes: [], lastTestAt: null },
      { expectationType: 'detection', current: true, estate: { held: 11, total: 12 }, missingAssetCount: 1, securityPlatformTypes: ['EDR', 'SIEM'], lastTestAt: NOW },
    ]);
  });

  it('should say a fresh failure among the missing findings lowers the control, older ones only expired', () => {
    const effectOf = (platforms: Array<MissingExpectationPlatform>) => readUniqueTechniqueFinding(uniqueInput({ platforms })).controls[0]?.effect;

    expect(effectOf([missing({ freshGotThrough: 1 })])).toBe('lowers');
    expect(effectOf([missing({ freshGotThrough: 0 })])).toBe('expired');
    expect(effectOf([missing({ gotThrough: 0, freshGotThrough: 0 })])).toBe('untested');
  });

  it('should name, per control, the platforms read into it, a control off the technique last', () => {
    const reading = readUniqueTechniqueFinding(uniqueInput({
      platforms: [missing({ securityPlatformType: 'XDR', definitionId: XDR_DEFINITION }), missing({}), missing({ securityPlatformType: null })],
      edges: [edge(CAP_AV, T1059_001)],
      definitionControls: [
        { definitionId: EDR_DEFINITION, capabilityId: CAP_EDR },
        { definitionId: EDR_DEFINITION, capabilityId: CAP_AV },
        { definitionId: XDR_DEFINITION, capabilityId: CAP_EDR },
      ],
    }));

    expect(reading.controls.map(({ externalId, effect, securityPlatformTypes }) => ({ externalId, effect, securityPlatformTypes }))).toEqual([
      { externalId: 'AV', effect: 'lowers', securityPlatformTypes: ['EDR'] },
      { externalId: 'EDR', effect: 'not_covered', securityPlatformTypes: ['EDR', 'XDR'] },
    ]);
  });

  it('should lead with the control most of the missing findings count against', () => {
    const reading = readUniqueTechniqueFinding(uniqueInput({
      platforms: [missing({ securityPlatformType: 'NDR', definitionId: NDR_DEFINITION, findings: 1 }), missing({ findings: 3 })],
      edges: [edge(CAP_EDR, T1059), edge(CAP_AV, T1059)],
      definitionControls: [{ definitionId: EDR_DEFINITION, capabilityId: CAP_EDR }, { definitionId: NDR_DEFINITION, capabilityId: CAP_AV }],
    }));

    expect(reading.controls.map(({ externalId }) => externalId)).toEqual(['EDR', 'AV']);
  });
});

const sibling = (overrides: Partial<SiblingExpectationRow>): SiblingExpectationRow => ({
  findingId: FINDING,
  evidenceId: FINDING,
  expectationType: 'prevention',
  evaluatedAt: NOW,
  runVerdict: 'applicable',
  runAt: NOW,
  ...overrides,
});

describe('readTestExpectationResults', () => {
  it('should read the finding\'s own result for its expectation and the worst of its test for the other', () => {
    expect(readTestExpectationResults([
      sibling({}),
      sibling({ evidenceId: 'other-prevention', runVerdict: 'dismissed' }),
      sibling({ evidenceId: 'detection-siem', expectationType: 'detection', runVerdict: 'dismissed' }),
      sibling({ evidenceId: 'detection-edr', expectationType: 'detection', runVerdict: 'applicable' }),
    ])).toEqual([{ evidenceId: FINDING, prevention: 'got_through', detection: 'got_through' }]);
  });

  it('should read no result for an expectation the test never ran or never heard back on', () => {
    expect(readTestExpectationResults([
      sibling({ runVerdict: 'dismissed' }),
      sibling({ evidenceId: 'detection', expectationType: 'detection', runVerdict: null, runAt: null }),
    ])).toEqual([{ evidenceId: FINDING, prevention: 'held', detection: null }]);
    expect(readTestExpectationResults([sibling({})])[0]?.detection).toBeNull();
  });
});
