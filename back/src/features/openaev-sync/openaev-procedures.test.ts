import { describe, expect, it, vi } from 'vitest';
import type { InjectExpectationOutput, InjectExpectationResult, InjectResponse } from './legacy/openaev-legacy-types';
import type { InjectProcedure } from './openaev-procedures';
import type { AttackObservation } from './openaev-types';
import {
  aggregateByPlatformType,
  createProcedureReader,
  expectationExposureFromStatus,
  expectationVerdicts,
  injectProcedureOf,
  verdictsByProcedure,
} from './openaev-procedures';

const r = (sourcePlatform: string | null, score: number | null): InjectExpectationResult =>
  ({ sourceId: 'x', sourcePlatform, score });

describe('aggregateByPlatformType', () => {
  const expectedScore = 100;

  it('returns empty map for empty results', () => {
    expect(aggregateByPlatformType([], expectedScore).size).toBe(0);
  });

  it('skips results with no sourcePlatform', () => {
    const results = [r(null, 100)];
    expect(aggregateByPlatformType(results, expectedScore).size).toBe(0);
  });

  it('isExposed=false when score >= expectedScore (detected/prevented)', () => {
    const results = [r('SIEM', 100)];
    const map = aggregateByPlatformType(results, expectedScore);
    expect(map.get('SIEM')).toEqual({ isExposed: false });
  });

  it('isExposed=true when score < expectedScore (missed)', () => {
    const results = [r('SIEM', 0)];
    const map = aggregateByPlatformType(results, expectedScore);
    expect(map.get('SIEM')).toEqual({ isExposed: true });
  });

  it('takes max score when multiple results for same platform type (max wins)', () => {
    const results = [r('SIEM', 0), r('SIEM', 100)];
    const map = aggregateByPlatformType(results, expectedScore);
    expect(map.get('SIEM')).toEqual({ isExposed: false });
  });

  it('preserves per-platform-type granularity', () => {
    const results = [r('SIEM', 0), r('EDR', 100)];
    const map = aggregateByPlatformType(results, expectedScore);
    expect(map.get('SIEM')).toEqual({ isExposed: true });
    expect(map.get('EDR')).toEqual({ isExposed: false });
  });

  it('handles partial score (non-zero but below expectedScore)', () => {
    const results = [r('NDR', 50)];
    const map = aggregateByPlatformType(results, expectedScore);
    expect(map.get('NDR')).toEqual({ isExposed: true });
  });

  it('handles missing score as 0', () => {
    const results = [r('SIEM', null)];
    const map = aggregateByPlatformType(results, expectedScore);
    expect(map.get('SIEM')).toEqual({ isExposed: true });
  });

  it('trims platform keys so padded values aggregate under their family', () => {
    const map = aggregateByPlatformType([r(' SIEM ', 100)], expectedScore);
    expect(map.get('SIEM')).toEqual({ isExposed: false });
  });

  it('skips whitespace-only platforms', () => {
    expect(aggregateByPlatformType([r('   ', 100)], expectedScore).size).toBe(0);
  });
});

describe('expectationExposureFromStatus', () => {
  it('is exposed on FAILED, held on SUCCESS whatever the case, and gives no verdict otherwise', () => {
    expect(expectationExposureFromStatus('FAILED')).toBe(true);
    expect(expectationExposureFromStatus('success')).toBe(false);
    expect(expectationExposureFromStatus('PENDING')).toBeNull();
    expect(expectationExposureFromStatus('PARTIAL')).toBeNull();
    expect(expectationExposureFromStatus(null)).toBeNull();
    expect(expectationExposureFromStatus(undefined)).toBeNull();
  });
});

const inject = (overrides: Partial<InjectResponse> = {}): InjectResponse => ({
  inject_id: 'inject-1',
  inject_attack_patterns: [{ attack_pattern_id: 'ap-1', attack_pattern_external_id: 'T1110.001' }],
  inject_injector_contract: { injector_contract_id: 'contract-1', injector_contract_labels: { en: 'Password spraying' } },
  ...overrides,
});

describe('injectProcedureOf', () => {
  it('prefixes the injector contract id with its tool and names it after its English label', () => {
    expect(injectProcedureOf(inject())).toEqual({
      techniques: ['T1110.001'],
      procedure: { id: 'openaev:contract-1', name: 'Password spraying' },
    });
  });

  it('lists every technique of the inject', () => {
    const attackPatterns = [
      { attack_pattern_id: 'ap-1', attack_pattern_external_id: 'T1110.001' },
      { attack_pattern_id: 'ap-2', attack_pattern_external_id: 'T1078' },
    ];

    expect(injectProcedureOf(inject({ inject_attack_patterns: attackPatterns })).techniques).toEqual(['T1110.001', 'T1078']);
  });

  it('names the procedure after a label in any language when it has no English one', () => {
    const labels = { en: '  ', fr: null, de: 'Passwort-Spraying' };

    expect(injectProcedureOf(inject({ inject_injector_contract: { injector_contract_id: 'contract-1', injector_contract_labels: labels } })).procedure)
      .toEqual({ id: 'openaev:contract-1', name: 'Passwort-Spraying' });
  });

  it('names the procedure after its id when the contract has no label', () => {
    expect(injectProcedureOf(inject({ inject_injector_contract: { injector_contract_id: 'contract-1', injector_contract_labels: null } })).procedure)
      .toEqual({ id: 'openaev:contract-1', name: 'contract-1' });
    expect(injectProcedureOf(inject({ inject_injector_contract: { injector_contract_id: 'contract-1', injector_contract_labels: { en: '' } } })).procedure?.name)
      .toBe('contract-1');
  });

  it('gives no procedure to an inject with no injector contract', () => {
    expect(injectProcedureOf(inject({ inject_injector_contract: null })).procedure).toBeNull();
    expect(injectProcedureOf(inject({ inject_injector_contract: undefined })).procedure).toBeNull();
    expect(injectProcedureOf(inject({ inject_injector_contract: { injector_contract_id: null } })).procedure).toBeNull();
  });
});

const expectation = (overrides: Partial<InjectExpectationOutput> = {}): InjectExpectationOutput => ({
  inject_expectation_id: 'exp-1',
  inject_expectation_type: 'DETECTION',
  inject_expectation_status: 'FAILED',
  inject_expectation_inject: 'inject-1',
  inject_expectation_asset: 'asset-1',
  inject_expectation_expected_score: 100,
  inject_expectation_results: [{ sourceId: 'x', sourcePlatform: 'SIEM', score: 0 }],
  ...overrides,
});

describe('expectationVerdicts', () => {
  it('gives no verdict while the expectation is pending', () => {
    expect(expectationVerdicts(expectation({ inject_expectation_status: 'PENDING' }))).toBeNull();
    expect(expectationVerdicts(expectation({ inject_expectation_status: null }))).toBeNull();
  });

  it('gives one unknown verdict from the status when no platform reported', () => {
    expect(expectationVerdicts(expectation({ inject_expectation_status: 'FAILED', inject_expectation_results: [] })))
      .toEqual([{ securityPlatformType: 'unknown', isExposed: true }]);
    expect(expectationVerdicts(expectation({ inject_expectation_status: 'SUCCESS', inject_expectation_results: [r(null, 100), r('  ', 100)] })))
      .toEqual([{ securityPlatformType: 'unknown', isExposed: false }]);
  });

  it('judges each platform against the expected score, whatever the status says', () => {
    const verdicts = expectationVerdicts(expectation({
      inject_expectation_status: 'SUCCESS',
      inject_expectation_results: [r('SIEM', 0), r('EDR', 100), r('EDR', 0)],
    }));

    expect(verdicts).toEqual([
      { securityPlatformType: 'SIEM', isExposed: true },
      { securityPlatformType: 'EDR', isExposed: false },
    ]);
  });

  it('falls back on the status for each platform when the expectation has no expected score', () => {
    expect(expectationVerdicts(expectation({
      inject_expectation_status: 'FAILED',
      inject_expectation_expected_score: null,
      inject_expectation_results: [r('SIEM', 100)],
    }))).toEqual([{ securityPlatformType: 'SIEM', isExposed: true }]);
  });

  it('trims the platform types so they line up with the family keys', () => {
    expect(expectationVerdicts(expectation({ inject_expectation_results: [r(' SIEM ', 100)] })))
      .toEqual([{ securityPlatformType: 'SIEM', isExposed: false }]);
  });
});

describe('verdictsByProcedure', () => {
  const observation = { assetId: 'asset-1', technique: 'T1110.001', expectationType: 'detection' as const };
  const spraying = { id: 'openaev:contract-1', name: 'Password spraying' };
  const stuffing = { id: 'openaev:contract-2', name: 'Credential stuffing' };
  const injects = new Map<string, InjectProcedure>([
    ['inject-1', { techniques: ['T1110.001'], procedure: spraying }],
    ['inject-2', { techniques: ['T1110.001', 'T1078'], procedure: stuffing }],
    ['inject-3', { techniques: ['T1110.001'], procedure: spraying }],
    ['inject-4', { techniques: ['T1078'], procedure: spraying }],
    ['inject-5', { techniques: ['T1110.001'], procedure: null }],
  ]);

  it('splits the observation by the procedure each inject played, each with its own verdicts', () => {
    const found = verdictsByProcedure(observation, [
      expectation({ inject_expectation_id: 'e1', inject_expectation_inject: 'inject-1', inject_expectation_results: [r('SIEM', 100)] }),
      expectation({ inject_expectation_id: 'e2', inject_expectation_inject: 'inject-2', inject_expectation_results: [r('SIEM', 0), r('EDR', 100)] }),
    ], injects);

    expect(found).toEqual([
      { procedure: spraying, verdicts: [{ securityPlatformType: 'SIEM', isExposed: false }] },
      { procedure: stuffing, verdicts: [{ securityPlatformType: 'SIEM', isExposed: true }, { securityPlatformType: 'EDR', isExposed: false }] },
    ]);
  });

  it('folds the injects of one procedure, a platform failed by either inject failing it', () => {
    const found = verdictsByProcedure(observation, [
      expectation({ inject_expectation_id: 'e1', inject_expectation_inject: 'inject-1', inject_expectation_results: [r('SIEM', 100), r('EDR', 100)] }),
      expectation({ inject_expectation_id: 'e2', inject_expectation_inject: 'inject-3', inject_expectation_results: [r('SIEM', 0), r('EDR', 100)] }),
    ], injects);

    expect(found).toEqual([{
      procedure: spraying,
      verdicts: [{ securityPlatformType: 'SIEM', isExposed: true }, { securityPlatformType: 'EDR', isExposed: false }],
    }]);
  });

  it('keeps the injects with no procedure together, under a null procedure', () => {
    expect(verdictsByProcedure(observation, [expectation({ inject_expectation_inject: 'inject-5' })], injects))
      .toEqual([{ procedure: null, verdicts: [{ securityPlatformType: 'SIEM', isExposed: true }] }]);
  });

  it('ignores the expectations of another asset, another type, another technique, an unknown inject and the pending ones', () => {
    const found = verdictsByProcedure(observation, [
      expectation({ inject_expectation_id: 'other-asset', inject_expectation_asset: 'asset-2' }),
      expectation({ inject_expectation_id: 'other-type', inject_expectation_type: 'PREVENTION' }),
      expectation({ inject_expectation_id: 'other-technique', inject_expectation_inject: 'inject-4' }),
      expectation({ inject_expectation_id: 'unknown-inject', inject_expectation_inject: 'inject-9' }),
      expectation({ inject_expectation_id: 'no-inject', inject_expectation_inject: null }),
      expectation({ inject_expectation_id: 'pending', inject_expectation_status: 'PENDING' }),
      expectation({ inject_expectation_id: 'mine', inject_expectation_inject: 'inject-2', inject_expectation_results: [r('NDR', 100)] }),
    ], injects);

    expect(found).toEqual([{ procedure: stuffing, verdicts: [{ securityPlatformType: 'NDR', isExposed: false }] }]);
  });

  it('gives null when no expectation matches, so the observation is read whole', () => {
    expect(verdictsByProcedure(observation, [], injects)).toBeNull();
    expect(verdictsByProcedure(observation, [expectation({ inject_expectation_asset: 'asset-2' })], injects)).toBeNull();
  });
});

describe('createProcedureReader', () => {
  const observation = (overrides: Partial<AttackObservation> = {}): AttackObservation => ({
    id: 'obs-1',
    updated_at: '2026-05-02T10:00:00Z',
    asset_id: 'asset-1',
    scenario_id: 'scenario-1',
    scenario_name: 'Credential Harvesting',
    last_simulation_id: 'sim-1',
    last_simulation_name: 'Spring Drill',
    last_simulation_start_date: '2026-05-01T09:00:00Z',
    last_simulation_status: 'FINISHED',
    last_inject_id: 'inject-1',
    attack_pattern_external_id: 'T1110.001',
    expectation_type: 'DETECTION',
    expectation_status: 'FAILED',
    platform_types_reporting: ['SIEM'],
    platform_types_succeeded: [],
    last_verified_at: '2026-05-02T09:30:00Z',
    ...overrides,
  });

  const makeClient = (expectations: Array<InjectExpectationOutput>) => ({
    getSimulationExpectations: vi.fn<(tenantId: string, simulationId: string) => Promise<Array<InjectExpectationOutput>>>().mockResolvedValue(expectations),
    getInject: vi.fn<(tenantId: string, injectId: string) => Promise<InjectResponse>>().mockImplementation((_tenantId, injectId) => Promise.resolve(inject({
      inject_id: injectId,
      inject_injector_contract: { injector_contract_id: `contract-${injectId}`, injector_contract_labels: { en: `Procedure of ${injectId}` } },
    }))),
  });

  it('splits an observation by the procedure of each inject of its simulation', async () => {
    const client = makeClient([
      expectation({ inject_expectation_id: 'e1', inject_expectation_inject: 'inject-1', inject_expectation_results: [r('SIEM', 100)] }),
      expectation({ inject_expectation_id: 'e2', inject_expectation_inject: 'inject-2', inject_expectation_results: [r('SIEM', 0)] }),
    ]);
    const read = createProcedureReader(client, 'oa-tenant', new AbortController().signal);

    const found = await read([observation()]);

    expect(found.get('obs-1')).toEqual([
      { procedure: { id: 'openaev:contract-inject-1', name: 'Procedure of inject-1' }, verdicts: [{ securityPlatformType: 'SIEM', isExposed: false }] },
      { procedure: { id: 'openaev:contract-inject-2', name: 'Procedure of inject-2' }, verdicts: [{ securityPlatformType: 'SIEM', isExposed: true }] },
    ]);
  });

  it('reads the expectations once per simulation and each inject once, across calls', async () => {
    const client = makeClient([
      expectation({ inject_expectation_id: 'e1', inject_expectation_inject: 'inject-1' }),
      expectation({ inject_expectation_id: 'e2', inject_expectation_inject: 'inject-2' }),
    ]);
    const read = createProcedureReader(client, 'oa-tenant', new AbortController().signal);

    await read([observation({ id: 'obs-1' }), observation({ id: 'obs-2', attack_pattern_external_id: 'T1078' })]);
    await read([observation({ id: 'obs-3' })]);

    expect(client.getSimulationExpectations).toHaveBeenCalledTimes(1);
    expect(client.getSimulationExpectations).toHaveBeenCalledWith('oa-tenant', 'sim-1');
    expect(client.getInject).toHaveBeenCalledTimes(2);
  });

  it('reads one expectations call per simulation', async () => {
    const client = makeClient([]);
    const read = createProcedureReader(client, 'oa-tenant', new AbortController().signal);

    await read([observation({ id: 'obs-1', last_simulation_id: 'sim-1' }), observation({ id: 'obs-2', last_simulation_id: 'sim-2' })]);

    expect(client.getSimulationExpectations.mock.calls.map(([, simulationId]) => simulationId)).toEqual(['sim-1', 'sim-2']);
  });

  it('does not read the injects of another asset', async () => {
    const client = makeClient([
      expectation({ inject_expectation_inject: 'inject-1', inject_expectation_asset: 'asset-2' }),
    ]);
    const read = createProcedureReader(client, 'oa-tenant', new AbortController().signal);

    const found = await read([observation()]);

    expect(client.getInject).not.toHaveBeenCalled();
    expect(found.get('obs-1')).toBeNull();
  });

  it('reads an observation whole when its expectations cannot be read', async () => {
    const client = makeClient([]);
    client.getSimulationExpectations.mockRejectedValue(new Error('boom'));
    const read = createProcedureReader(client, 'oa-tenant', new AbortController().signal);

    const found = await read([observation()]);

    expect(found.has('obs-1')).toBe(false);
  });

  it('reads an observation whole when an inject cannot be read, and the others still split', async () => {
    const client = makeClient([
      expectation({ inject_expectation_id: 'e1', inject_expectation_inject: 'inject-1' }),
    ]);
    client.getInject.mockRejectedValue(new Error('boom'));
    const read = createProcedureReader(client, 'oa-tenant', new AbortController().signal);

    const found = await read([observation()]);

    expect(found.get('obs-1')).toBeNull();
  });

  it('leaves an observation with no simulation, or an unknown expectation type, out of the split', async () => {
    const client = makeClient([expectation()]);
    const read = createProcedureReader(client, 'oa-tenant', new AbortController().signal);

    const found = await read([observation({ id: 'no-sim', last_simulation_id: null }), observation({ id: 'manual', expectation_type: 'MANUAL' })]);

    expect(found.has('no-sim')).toBe(false);
    expect(found.get('manual')).toBeNull();
  });
});
