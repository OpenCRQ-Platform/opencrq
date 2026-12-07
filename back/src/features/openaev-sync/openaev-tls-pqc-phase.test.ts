import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenaevInjectDetail, OpenaevInjectFinding } from './openaev-tls-pqc';
import type { OpenaevTlsPqcClient } from './openaev-tls-pqc-client';
import type { TlsPqcPhaseServices } from './openaev-tls-pqc-phase';
import { OpenaevNotFoundError } from './openaev-api-client';
import { syncTlsPqcChecks } from './openaev-tls-pqc-phase';

vi.mock('../../utils/logger', () => ({
  createLogger: () => ({ logTrace: vi.fn(), logWarn: vi.fn() }),
}));

const NOW = new Date('2026-12-05T12:00:00Z');
const page = <T>(content: Array<T>) => ({ content, last: true });

const tlsPqcInject = (injectId: string, finishedAt: string, assetIds: Array<string>, overrides: Partial<OpenaevInjectDetail> = {}): OpenaevInjectDetail => ({
  inject_id: injectId,
  inject_exercise: null,
  inject_injector_contract: { injector_contract_injector_type: 'openaev_tls_pqc' },
  inject_status: { status_name: 'SUCCESS', tracking_end_date: finishedAt },
  inject_assets: assetIds,
  inject_asset_groups: [],
  ...overrides,
});

const finding = (value: string, assetIds: Array<string>): OpenaevInjectFinding => ({
  finding_id: `finding-${value.length}`,
  finding_type: 'vulnerability',
  finding_value: value,
  finding_assets: assetIds.map((assetId) => ({ asset_id: assetId })),
});

const mocks = {
  searchAtomicTestings: vi.fn(),
  searchFinishedSimulations: vi.fn(),
  searchSimulationInjects: vi.fn(),
  getInject: vi.fn(),
  injectExists: vi.fn(),
  searchInjectFindings: vi.fn(),
  listAssetGroups: vi.fn(),
  getAssetExecutionTraces: vi.fn(),
  recordCheckVerdicts: vi.fn(),
  listLiveCheckInjects: vi.fn(),
  markCheckInjectsGone: vi.fn(),
  getTlsPqcCursor: vi.fn(),
  saveTlsPqcCursor: vi.fn(),
  bulkUpsertEvidence: vi.fn(),
  markScopesEnumerated: vi.fn(),
  recomputeEvidenceStateForAssets: vi.fn(),
  findMisconfigurationObservedAtByScope: vi.fn(),
  getSimulation: vi.fn(),
  getScenario: vi.fn(),
  listScenarioInjects: vi.fn(),
  listTags: vi.fn(),
  listLiveControlPointScenarios: vi.fn(),
  recordControlPoints: vi.fn(),
  listMisconfigurationRuleTargets: vi.fn(),
};

const DEFAULT_KEY_EXCHANGE_RULE = { check: 'tls-pqc', kind: 'no_hybrid_key_exchange', capabilityId: 'layer-id', capabilityExternalId: 'DIT-PQC' } as const;

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- only the calls the phase makes are provided
const client = {
  searchAtomicTestings: mocks.searchAtomicTestings,
  searchFinishedSimulations: mocks.searchFinishedSimulations,
  searchSimulationInjects: mocks.searchSimulationInjects,
  getInject: mocks.getInject,
  injectExists: mocks.injectExists,
  searchInjectFindings: mocks.searchInjectFindings,
  listAssetGroups: mocks.listAssetGroups,
  getAssetExecutionTraces: mocks.getAssetExecutionTraces,
  getSimulation: mocks.getSimulation,
  getScenario: mocks.getScenario,
  listScenarioInjects: mocks.listScenarioInjects,
  listTags: mocks.listTags,
} as unknown as OpenaevTlsPqcClient;

const svc: TlsPqcPhaseServices = {
  openaevConnector: {
    getTlsPqcCursor: mocks.getTlsPqcCursor,
    saveTlsPqcCursor: mocks.saveTlsPqcCursor,
    recordCheckVerdicts: mocks.recordCheckVerdicts,
    listLiveCheckInjects: mocks.listLiveCheckInjects,
    markCheckInjectsGone: mocks.markCheckInjectsGone,
  },
  supportingAssets: {
    bulkUpsertEvidence: mocks.bulkUpsertEvidence,
    markScopesEnumerated: mocks.markScopesEnumerated,
    recomputeEvidenceStateForAssets: mocks.recomputeEvidenceStateForAssets,
    findMisconfigurationObservedAtByScope: mocks.findMisconfigurationObservedAtByScope,
  },
  controlPoints: {
    listLiveControlPointScenarios: mocks.listLiveControlPointScenarios,
    recordControlPoints: mocks.recordControlPoints,
    listMisconfigurationRuleTargets: mocks.listMisconfigurationRuleTargets,
  },
};

/** Each simulation launched from the scenario named, which OpenAEV serves with one `tls-pqc` inject. */
const givenScenarios = (scenarioBySimulation: Record<string, string | null>) => {
  mocks.getSimulation.mockImplementation((_tenantId: string, simulationId: string) => Promise.resolve({
    exercise_id: simulationId, exercise_scenario: scenarioBySimulation[simulationId] ?? null, exercise_end_date: '2026-12-04T11:00:00Z',
  }));
  mocks.getScenario.mockImplementation((_tenantId: string, scenarioId: string) => Promise.resolve({
    scenario_id: scenarioId, scenario_name: `Scenario ${scenarioId}`, scenario_tags: ['tag-pq'], scenario_recurrence: '0 0 6 * * 1',
  }));
  mocks.listScenarioInjects.mockResolvedValue([{ inject_id: 'scenario-inject', inject_type: 'openaev_tls_pqc' }]);
  mocks.listTags.mockResolvedValue([{ tag_id: 'tag-pq', tag_name: 'post-quantum' }]);
};

const sync = (overrides: { signal?: AbortSignal, assetIdMap?: Map<string, string> } = {}) => syncTlsPqcChecks({
  client,
  svc,
  connectorId: 'connector-1',
  openaevTenantId: 'oa-tenant-1',
  assetIdMap: overrides.assetIdMap ?? new Map([['asset-a', 'sa-a'], ['asset-b', 'sa-b']]),
  signal: overrides.signal ?? new AbortController().signal,
  now: () => NOW,
});

const givenInjects = (injects: Array<OpenaevInjectDetail>, findings: Record<string, Array<OpenaevInjectFinding>>) => {
  mocks.searchAtomicTestings.mockResolvedValue(page(injects.map((inject) => ({ inject_id: inject.inject_id, inject_type: 'openaev_tls_pqc', inject_updated_at: '2026-12-04T00:00:00Z' }))));
  mocks.getInject.mockImplementation((_tenantId: string, injectId: string) => Promise.resolve(injects.find((inject) => inject.inject_id === injectId)));
  mocks.searchInjectFindings.mockImplementation((_tenantId: string, injectId: string) => Promise.resolve(page(findings[injectId] ?? [])));
};

const writtenRows = (): Array<unknown> => mocks.bulkUpsertEvidence.mock.calls.flatMap((call: Array<Array<unknown>>) => call[0]);

describe('syncTlsPqcChecks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.searchAtomicTestings.mockResolvedValue(page([]));
    mocks.searchFinishedSimulations.mockResolvedValue(page([]));
    mocks.searchSimulationInjects.mockResolvedValue(page([]));
    mocks.searchInjectFindings.mockResolvedValue(page([]));
    mocks.listAssetGroups.mockResolvedValue([]);
    mocks.getAssetExecutionTraces.mockResolvedValue([]);
    mocks.getTlsPqcCursor.mockResolvedValue(null);
    mocks.findMisconfigurationObservedAtByScope.mockResolvedValue(new Map());
    mocks.listLiveCheckInjects.mockResolvedValue([]);
    mocks.listLiveControlPointScenarios.mockResolvedValue([]);
    mocks.listMisconfigurationRuleTargets.mockResolvedValue([DEFAULT_KEY_EXCHANGE_RULE]);
    givenScenarios({});
  });

  it('imports the findings of a finished check on a known asset as misconfigurations', async () => {
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a'])], {
      'inject-1': [finding('a.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'])],
    });

    await sync();

    expect(writtenRows()).toEqual([expect.objectContaining({ supportingAssetId: 'sa-a', misconfigurationKind: 'no_tls13', misconfigurationPort: 443, sourceInjectId: 'inject-1' })]);
  });

  it('skips a finding on an asset OpenCRQ does not know, and one on a target with no asset', async () => {
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-unknown'])], {
      'inject-1': [
        finding('u.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-unknown']),
        finding('manual.example:443: TLS 1.3 not supported [no TLS 1.3]', []),
      ],
    });

    await sync();

    expect(mocks.bulkUpsertEvidence).not.toHaveBeenCalled();
    expect(mocks.markScopesEnumerated).not.toHaveBeenCalled();
  });

  it('marks each asset its latest check targeted as walked before writing, then closes what that check no longer reports', async () => {
    const order: Array<string> = [];
    mocks.markScopesEnumerated.mockImplementation(() => {
      order.push('enumerate');
      return Promise.resolve();
    });
    mocks.bulkUpsertEvidence.mockImplementation(() => {
      order.push('write');
      return Promise.resolve();
    });
    mocks.recomputeEvidenceStateForAssets.mockImplementation(() => {
      order.push('recompute');
      return Promise.resolve();
    });
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a', 'asset-b'])], {
      'inject-1': [finding('a.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'])],
    });

    await sync();

    expect(order).toEqual(['enumerate', 'write', 'recompute']);
    expect(mocks.markScopesEnumerated).toHaveBeenCalledWith(expect.objectContaining({
      connectorId: 'connector-1',
      pairs: expect.arrayContaining([{ supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a' }, { supportingAssetId: 'sa-b', scope: 'tls-pqc:asset-b' }]),
    }));
    expect(mocks.recomputeEvidenceStateForAssets).toHaveBeenCalledWith({ supportingAssetIds: ['sa-a', 'sa-b'], reason: expect.any(String) });
  });

  it('reads each asset from its latest check only', async () => {
    givenInjects([
      tlsPqcInject('inject-old', '2026-12-01T10:00:00Z', ['asset-a']),
      tlsPqcInject('inject-new', '2026-12-04T10:00:00Z', ['asset-a']),
    ], {
      'inject-old': [finding('a.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'])],
    });

    await sync();

    expect(mocks.bulkUpsertEvidence).not.toHaveBeenCalled();
    expect(mocks.markScopesEnumerated).toHaveBeenCalledWith(expect.objectContaining({ pairs: [{ supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a' }] }));
  });

  it('reaches an asset through the group the check targeted', async () => {
    mocks.listAssetGroups.mockResolvedValue([{ asset_group_id: 'group-1', asset_group_name: 'Edge', asset_group_assets: ['asset-b'], asset_group_dynamic_assets: [] }]);
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', [], { inject_asset_groups: ['group-1'] })], {});

    await sync();

    expect(mocks.markScopesEnumerated).toHaveBeenCalledWith(expect.objectContaining({ pairs: [{ supportingAssetId: 'sa-b', scope: 'tls-pqc:asset-b' }] }));
  });

  it('does not read a check as the latest of an asset that already holds a newer one', async () => {
    mocks.findMisconfigurationObservedAtByScope.mockResolvedValue(new Map([['tls-pqc:asset-a', new Date('2026-12-05T00:00:00Z')]]));
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a'])], {
      'inject-1': [finding('a.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'])],
    });

    await sync();

    expect(mocks.markScopesEnumerated).not.toHaveBeenCalled();
    expect(mocks.bulkUpsertEvidence).not.toHaveBeenCalled();
  });

  it('finds the checks of the simulations that finished, and ignores the injects of any other injector', async () => {
    mocks.searchFinishedSimulations.mockResolvedValue(page([{ exercise_id: 'simulation-1', exercise_updated_at: '2026-12-04T00:00:00Z' }]));
    mocks.searchSimulationInjects.mockResolvedValue(page([
      { inject_id: 'inject-1', inject_type: 'openaev_tls_pqc' },
      { inject_id: 'inject-nmap', inject_type: 'openaev_nmap' },
    ]));
    mocks.getInject.mockResolvedValue(tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a']));

    await sync();

    expect(mocks.getInject.mock.calls).toEqual([['oa-tenant-1', 'inject-1']]);
  });

  it('leaves out an inject deleted between its listing and its read', async () => {
    mocks.searchAtomicTestings.mockResolvedValue(page([{ inject_id: 'inject-gone', inject_type: 'openaev_tls_pqc' }]));
    mocks.getInject.mockRejectedValue(new OpenaevNotFoundError('gone'));

    await sync();

    expect(mocks.markScopesEnumerated).not.toHaveBeenCalled();
    expect(mocks.saveTlsPqcCursor).toHaveBeenCalledOnce();
  });

  it('resumes where the last completed reading started, and records where this one started', async () => {
    mocks.getTlsPqcCursor.mockResolvedValue('2026-12-04T00:00:00.000Z');
    mocks.searchAtomicTestings.mockResolvedValue(page([
      { inject_id: 'inject-new', inject_type: 'openaev_tls_pqc', inject_updated_at: '2026-12-04T06:00:00Z' },
      { inject_id: 'inject-old', inject_type: 'openaev_tls_pqc', inject_updated_at: '2026-12-03T06:00:00Z' },
    ]));
    mocks.getInject.mockResolvedValue(tlsPqcInject('inject-new', '2026-12-04T06:00:00Z', ['asset-a']));

    await sync();

    expect(mocks.getInject.mock.calls).toEqual([['oa-tenant-1', 'inject-new']]);
    expect(mocks.saveTlsPqcCursor).toHaveBeenCalledWith({ connectorId: 'connector-1', openaevTenantId: 'oa-tenant-1', cursor: NOW.toISOString() });
  });

  it('looks thirty days back at most', async () => {
    mocks.searchAtomicTestings.mockResolvedValue(page([
      { inject_id: 'inject-recent', inject_type: 'openaev_tls_pqc', inject_updated_at: '2026-11-20T00:00:00Z' },
      { inject_id: 'inject-ancient', inject_type: 'openaev_tls_pqc', inject_updated_at: '2026-10-01T00:00:00Z' },
    ]));
    mocks.getInject.mockResolvedValue(tlsPqcInject('inject-recent', '2026-11-20T00:00:00Z', ['asset-a']));

    await sync();

    expect(mocks.getInject.mock.calls).toEqual([['oa-tenant-1', 'inject-recent']]);
  });

  it('keeps the cursor where it was when the reading is cut short', async () => {
    const controller = new AbortController();
    mocks.searchAtomicTestings.mockImplementation(() => {
      controller.abort();
      return Promise.resolve(page([]));
    });

    await sync({ signal: controller.signal });

    expect(mocks.saveTlsPqcCursor).not.toHaveBeenCalled();
  });
});

describe('the verdicts of syncTlsPqcChecks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.searchAtomicTestings.mockResolvedValue(page([]));
    mocks.searchFinishedSimulations.mockResolvedValue(page([]));
    mocks.searchSimulationInjects.mockResolvedValue(page([]));
    mocks.searchInjectFindings.mockResolvedValue(page([]));
    mocks.listAssetGroups.mockResolvedValue([]);
    mocks.getAssetExecutionTraces.mockResolvedValue([]);
    mocks.getTlsPqcCursor.mockResolvedValue(null);
    mocks.findMisconfigurationObservedAtByScope.mockResolvedValue(new Map());
    mocks.listLiveCheckInjects.mockResolvedValue([]);
    mocks.listLiveControlPointScenarios.mockResolvedValue([]);
    mocks.listMisconfigurationRuleTargets.mockResolvedValue([DEFAULT_KEY_EXCHANGE_RULE]);
    givenScenarios({});
  });

  const recorded = (): Array<unknown> => mocks.recordCheckVerdicts.mock.calls.flatMap((call: Array<{ verdicts: Array<unknown> }>) => call[0].verdicts);

  it('records a verdict per asset the check targeted, with the inject, its scenario, its finish date and its source', async () => {
    givenScenarios({ 'simulation-1': 'scenario-1' });
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a', 'asset-b'], { inject_exercise: 'simulation-1' })], {
      'inject-1': [finding('a.example:443: hybrid post-quantum key exchange X25519MLKEM768 not negotiated (group unknown): traffic is exposed to harvest now, decrypt later [no hybrid key exchange]', ['asset-a'])],
    });

    await sync();

    expect(mocks.recordCheckVerdicts).toHaveBeenCalledWith(expect.objectContaining({ connectorId: 'connector-1' }));
    expect(recorded()).toEqual(expect.arrayContaining([
      {
        supportingAssetId: 'sa-a',
        openaevAssetId: 'asset-a',
        checkName: 'tls-pqc',
        injectId: 'inject-1',
        simulationId: 'simulation-1',
        openaevScenarioId: 'scenario-1',
        checkedAt: new Date('2026-12-04T10:00:00Z'),
        misconfigurationKinds: ['no_hybrid_key_exchange'],
        verdict: 'failed',
        source: 'deduction',
      },
      expect.objectContaining({ supportingAssetId: 'sa-b', verdict: 'passed', source: 'deduction', misconfigurationKinds: [] }),
    ]));
    expect(recorded()).toHaveLength(2);
  });

  it('reads from the trace the check left on each asset that it was checked, and from its findings whether it passed', async () => {
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a'])], {
      'inject-1': [finding('a.example:443: legacy protocol TLSv1 accepted [legacy protocol]', ['asset-a'])],
    });
    mocks.getAssetExecutionTraces.mockResolvedValue([{ execution_status: 'WARNING', execution_message: 'a.example (asset a): not post-quantum ready' }]);

    await sync();

    expect(mocks.getAssetExecutionTraces).toHaveBeenCalledWith('oa-tenant-1', 'inject-1', 'asset-a');
    expect(recorded()).toEqual([expect.objectContaining({ supportingAssetId: 'sa-a', verdict: 'passed', source: 'trace' })]);
  });

  it('records the verdict of every run in the window, the older ones as history', async () => {
    givenInjects([
      tlsPqcInject('inject-old', '2026-12-01T10:00:00Z', ['asset-a']),
      tlsPqcInject('inject-new', '2026-12-04T10:00:00Z', ['asset-a']),
    ], {
      'inject-old': [finding('a.example:443: hybrid post-quantum key exchange X25519MLKEM768 not negotiated (group unknown): traffic is exposed to harvest now, decrypt later [no hybrid key exchange]', ['asset-a'])],
    });

    await sync();

    expect(recorded()).toEqual(expect.arrayContaining([
      expect.objectContaining({ injectId: 'inject-old', verdict: 'failed' }),
      expect.objectContaining({ injectId: 'inject-new', verdict: 'passed' }),
    ]));
  });

  it('reaches an asset through a group, and gives none to an asset OpenCRQ does not know or a target with no asset', async () => {
    mocks.listAssetGroups.mockResolvedValue([{ asset_group_id: 'group-1', asset_group_name: 'Edge', asset_group_assets: ['asset-b', 'asset-unknown'], asset_group_dynamic_assets: [] }]);
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', [], { inject_asset_groups: ['group-1'] })], {
      'inject-1': [finding('manual.example:443: TLS 1.3 not supported [no TLS 1.3]', [])],
    });

    await sync();

    expect(recorded()).toEqual([expect.objectContaining({ supportingAssetId: 'sa-b', openaevAssetId: 'asset-b', verdict: 'passed' })]);
  });

  it('credits a run that left traces only with the assets it left one on, not with a member its group gained since', async () => {
    mocks.listAssetGroups.mockResolvedValue([{ asset_group_id: 'group-1', asset_group_name: 'Edge', asset_group_assets: ['asset-a', 'asset-b'], asset_group_dynamic_assets: [] }]);
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', [], { inject_asset_groups: ['group-1'] })], {});
    mocks.getAssetExecutionTraces.mockImplementation((_tenantId: string, _injectId: string, assetId: string) =>
      Promise.resolve(assetId === 'asset-a' ? [{ execution_status: 'EXECUTED', execution_message: 'a.example (asset a): post-quantum ready' }] : []));

    await sync();

    expect(recorded()).toEqual([expect.objectContaining({ supportingAssetId: 'sa-a', verdict: 'passed', source: 'trace' })]);
    expect(mocks.markScopesEnumerated).toHaveBeenCalledWith(expect.objectContaining({ pairs: [{ supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a' }] }));
  });

  it('credits the members of a group only to its latest run when no run left a trace', async () => {
    mocks.listAssetGroups.mockResolvedValue([{ asset_group_id: 'group-1', asset_group_name: 'Edge', asset_group_assets: ['asset-a', 'asset-b'], asset_group_dynamic_assets: [] }]);
    givenInjects([
      tlsPqcInject('inject-old', '2026-12-01T10:00:00Z', [], { inject_asset_groups: ['group-1'] }),
      tlsPqcInject('inject-new', '2026-12-04T10:00:00Z', [], { inject_asset_groups: ['group-1'] }),
    ], {});

    await sync();

    expect(recorded()).toEqual(expect.arrayContaining([
      expect.objectContaining({ supportingAssetId: 'sa-a', injectId: 'inject-new' }),
      expect.objectContaining({ supportingAssetId: 'sa-b', injectId: 'inject-new' }),
    ]));
    expect(recorded()).toHaveLength(2);
  });

  it('leaves the findings of an asset its latest run did not test as they were, and records that run as skipped', async () => {
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a'])], {});
    mocks.getAssetExecutionTraces.mockResolvedValue([{ execution_status: 'WARNING', execution_message: 'a.example: not scanned, no hostname (target property hostname)' }]);

    await sync();

    expect(recorded()).toEqual([expect.objectContaining({ supportingAssetId: 'sa-a', verdict: 'skipped', source: 'trace' })]);
    expect(mocks.markScopesEnumerated).not.toHaveBeenCalled();
    expect(mocks.bulkUpsertEvidence).not.toHaveBeenCalled();
    expect(mocks.recomputeEvidenceStateForAssets).not.toHaveBeenCalled();
  });

  it('reads an asset\'s findings from the latest run that tested it, past a newer one that did not', async () => {
    givenInjects([
      tlsPqcInject('inject-old', '2026-12-01T10:00:00Z', ['asset-a']),
      tlsPqcInject('inject-new', '2026-12-04T10:00:00Z', ['asset-a']),
    ], {
      'inject-old': [finding('a.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'])],
    });
    mocks.getAssetExecutionTraces.mockImplementation((_tenantId: string, injectId: string) => Promise.resolve(injectId === 'inject-new'
      ? [{ execution_status: 'ERROR', execution_message: 'a.example: connection refused' }]
      : [{ execution_status: 'WARNING', execution_message: 'a.example (asset a): not post-quantum ready (a.example:443)' }]));

    await sync();

    expect(writtenRows()).toEqual([expect.objectContaining({ supportingAssetId: 'sa-a', misconfigurationKind: 'no_tls13', sourceInjectId: 'inject-old' })]);
    expect(mocks.markScopesEnumerated).toHaveBeenCalledWith(expect.objectContaining({ pairs: [{ supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a' }] }));
    expect(recorded()).toEqual(expect.arrayContaining([
      expect.objectContaining({ injectId: 'inject-old', verdict: 'passed' }),
      expect.objectContaining({ injectId: 'inject-new', verdict: 'skipped' }),
    ]));
  });

  it('deduces from the findings alone when the inject is gone before its traces are read', async () => {
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a'])], {
      'inject-1': [finding('a.example:443: hybrid post-quantum key exchange X25519MLKEM768 not negotiated (group unknown): traffic is exposed to harvest now, decrypt later [no hybrid key exchange]', ['asset-a'])],
    });
    mocks.getAssetExecutionTraces.mockRejectedValue(new OpenaevNotFoundError('gone'));

    await sync();

    expect(recorded()).toEqual([expect.objectContaining({ verdict: 'failed', source: 'deduction' })]);
    expect(mocks.saveTlsPqcCursor).toHaveBeenCalledOnce();
  });

  it('keeps the cursor where it was when the traces cannot be read', async () => {
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a'])], {});
    mocks.getAssetExecutionTraces.mockRejectedValue(new Error('OpenAEV auth error (403)'));

    await expect(sync()).rejects.toThrow('403');

    expect(mocks.recordCheckVerdicts).not.toHaveBeenCalled();
    expect(mocks.saveTlsPqcCursor).not.toHaveBeenCalled();
  });

  it('marks gone the injects of earlier verdicts that OpenAEV answers 404 for, never one it just read', async () => {
    givenInjects([tlsPqcInject('inject-new', '2026-12-04T10:00:00Z', ['asset-a'])], {});
    mocks.listLiveCheckInjects.mockResolvedValue(['inject-new', 'inject-relaunched', 'inject-kept']);
    mocks.injectExists.mockImplementation((_tenantId: string, injectId: string) => Promise.resolve(injectId === 'inject-kept'));

    const result = await sync();

    expect(mocks.listLiveCheckInjects).toHaveBeenCalledWith({ connectorId: 'connector-1', openaevTenantId: 'oa-tenant-1' });
    expect(mocks.injectExists.mock.calls).toEqual(expect.arrayContaining([['oa-tenant-1', 'inject-relaunched'], ['oa-tenant-1', 'inject-kept']]));
    expect(mocks.injectExists).toHaveBeenCalledTimes(2);
    expect(mocks.markCheckInjectsGone).toHaveBeenCalledWith({ connectorId: 'connector-1', injectIds: ['inject-relaunched'] });
    expect(result.goneInjects).toBe(1);
  });

  it('marks only the injects OpenAEV answered 404 for when it fails to answer for others, and goes on', async () => {
    mocks.listLiveCheckInjects.mockResolvedValue(['inject-relaunched', 'inject-unanswered']);
    mocks.injectExists.mockImplementation((_tenantId: string, injectId: string) => (injectId === 'inject-unanswered'
      ? Promise.reject(new Error('OpenAEV error (503)'))
      : Promise.resolve(false)));

    const result = await sync();

    expect(mocks.markCheckInjectsGone).toHaveBeenCalledWith({ connectorId: 'connector-1', injectIds: ['inject-relaunched'] });
    expect(result.goneInjects).toBe(1);
    expect(mocks.saveTlsPqcCursor).toHaveBeenCalledOnce();
  });

  it('marks nothing gone when the reading is cut short', async () => {
    const controller = new AbortController();
    mocks.listLiveCheckInjects.mockResolvedValue(['inject-relaunched']);
    mocks.injectExists.mockImplementation(() => {
      controller.abort();
      return Promise.resolve(false);
    });

    await sync({ signal: controller.signal });

    expect(mocks.markCheckInjectsGone).not.toHaveBeenCalled();
  });
});

describe('the control points of syncTlsPqcChecks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.searchAtomicTestings.mockResolvedValue(page([]));
    mocks.searchFinishedSimulations.mockResolvedValue(page([]));
    mocks.searchSimulationInjects.mockResolvedValue(page([]));
    mocks.searchInjectFindings.mockResolvedValue(page([]));
    mocks.listAssetGroups.mockResolvedValue([]);
    mocks.getAssetExecutionTraces.mockResolvedValue([]);
    mocks.getTlsPqcCursor.mockResolvedValue(null);
    mocks.findMisconfigurationObservedAtByScope.mockResolvedValue(new Map());
    mocks.listLiveCheckInjects.mockResolvedValue([]);
    mocks.listLiveControlPointScenarios.mockResolvedValue([]);
    mocks.listMisconfigurationRuleTargets.mockResolvedValue([DEFAULT_KEY_EXCHANGE_RULE]);
    givenScenarios({});
  });

  const recordedVerdicts = (): Array<{ openaevScenarioId: string | null }> =>
    mocks.recordCheckVerdicts.mock.calls.flatMap((call: Array<{ verdicts: Array<{ openaevScenarioId: string | null }> }>) => call[0].verdicts);

  it('records the scenario of every finished simulation, with its tags, recurrence, injectors and last run, before the verdicts', async () => {
    givenScenarios({ 'simulation-1': 'scenario-1', 'simulation-2': 'scenario-1' });
    mocks.searchFinishedSimulations.mockResolvedValue(page([
      { exercise_id: 'simulation-1', exercise_updated_at: '2026-12-04T00:00:00Z' },
      { exercise_id: 'simulation-2', exercise_updated_at: '2026-12-03T00:00:00Z' },
    ]));

    await sync();

    expect(mocks.recordControlPoints).toHaveBeenCalledWith({
      connectorId: 'connector-1',
      openaevTenantId: 'oa-tenant-1',
      controlPoints: [{
        openaevScenarioId: 'scenario-1',
        name: 'Scenario scenario-1',
        tags: ['post-quantum'],
        injectorTypes: ['openaev_tls_pqc'],
        recurrence: '0 0 6 * * 1',
        recurrenceStart: null,
        recurrenceEnd: null,
        lastSimulationId: expect.stringMatching(/^simulation-/),
        lastRunAt: new Date('2026-12-04T11:00:00Z'),
      }],
      goneScenarioIds: [],
    });
    expect(mocks.recordControlPoints.mock.invocationCallOrder[0]).toBeLessThan(mocks.recordCheckVerdicts.mock.invocationCallOrder[0]);
  });

  it('gives an atomic testing no scenario, and marks gone a recorded scenario OpenAEV no longer has', async () => {
    mocks.listLiveControlPointScenarios.mockResolvedValue(['scenario-deleted']);
    mocks.getScenario.mockRejectedValue(new OpenaevNotFoundError('gone'));
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a'])], {});

    await sync();

    expect(mocks.recordControlPoints).toHaveBeenCalledWith(expect.objectContaining({ controlPoints: [], goneScenarioIds: ['scenario-deleted'] }));
    expect(recordedVerdicts()).toEqual([expect.objectContaining({ openaevScenarioId: null })]);
  });

  it('reads a verdict of a scenario OpenAEV did not answer for as a one-off test, and marks nothing gone', async () => {
    givenScenarios({ 'simulation-1': 'scenario-1' });
    mocks.getScenario.mockRejectedValue(new Error('timeout'));
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a'], { inject_exercise: 'simulation-1' })], {});

    await sync();

    expect(mocks.recordControlPoints).toHaveBeenCalledWith(expect.objectContaining({ controlPoints: [], goneScenarioIds: [] }));
    expect(recordedVerdicts()).toEqual([expect.objectContaining({ openaevScenarioId: null })]);
  });
});
