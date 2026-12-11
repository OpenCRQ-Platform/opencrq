import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MisconfigurationEvidenceRow, OpenaevInjectDetail, OpenaevInjectFinding } from './openaev-tls-pqc';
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
  getInjectStatusAllTraces: vi.fn(),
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
};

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
  getInjectStatusAllTraces: mocks.getInjectStatusAllTraces,
  getSimulation: mocks.getSimulation,
  getScenario: mocks.getScenario,
  listScenarioInjects: mocks.listScenarioInjects,
  listTags: mocks.listTags,
} as unknown as OpenaevTlsPqcClient;

const svc: TlsPqcPhaseServices = {
  openaevConnector: {
    getTlsPqcCursor: mocks.getTlsPqcCursor,
    saveTlsPqcCursor: mocks.saveTlsPqcCursor,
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

const resetMocks = () => {
  mocks.searchAtomicTestings.mockResolvedValue(page([]));
  mocks.searchFinishedSimulations.mockResolvedValue(page([]));
  mocks.searchSimulationInjects.mockResolvedValue(page([]));
  mocks.searchInjectFindings.mockResolvedValue(page([]));
  mocks.listAssetGroups.mockResolvedValue([]);
  mocks.getAssetExecutionTraces.mockResolvedValue([]);
  mocks.getInjectStatusAllTraces.mockResolvedValue({});
  mocks.getTlsPqcCursor.mockResolvedValue(null);
  mocks.findMisconfigurationObservedAtByScope.mockResolvedValue(new Map());
  mocks.listLiveControlPointScenarios.mockResolvedValue([]);
  givenScenarios({});
};

const writtenRows = (): Array<MisconfigurationEvidenceRow> => mocks.bulkUpsertEvidence.mock.calls.flatMap((call: Array<Array<MisconfigurationEvidenceRow>>) => call[0]);

describe('syncTlsPqcChecks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMocks();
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

  it('closes what the latest run of an asset no longer reports, an older run of the window being one more occurrence', async () => {
    givenInjects([
      tlsPqcInject('inject-old', '2026-12-01T10:00:00Z', ['asset-a']),
      tlsPqcInject('inject-new', '2026-12-04T10:00:00Z', ['asset-a']),
    ], {
      'inject-old': [finding('a.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'])],
    });

    await sync();

    expect(writtenRows()).toEqual([expect.objectContaining({ sourceInjectId: 'inject-old', misconfigurationKind: 'no_tls13' })]);
    expect(mocks.markScopesEnumerated).toHaveBeenCalledWith(expect.objectContaining({
      pairs: [{ supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a' }, { supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a:443' }],
    }));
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

describe('the checks of syncTlsPqcChecks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMocks();
  });

  const report = (endpoints: Array<Record<string, unknown>>) => ({
    status_main_traces: [{ execution_time: '2026-12-04T10:00:00Z', execution_structured_output: { action_output: JSON.stringify({ endpoints }) } }],
  });
  const reached = (assetId: string, port: number, overrides: Record<string, unknown> = {}) => ({
    asset_id: assetId, port, reachable: true, hybrid_pqc: true, negotiated_group: 'X25519MLKEM768', accepted_versions: ['TLSv1.3'], ...overrides,
  });
  const states = (): Array<string> => writtenRows()
    .map((row) => `${row.sourceInjectId} ${row.supportingAssetId} ${row.misconfigurationKind}:${row.misconfigurationPort ?? ''} ${row.isExposed ? 'failed' : 'passed'}`);

  it('writes every check of every port the report proves tested, failed where the run reported its defect, with the run and its scenario', async () => {
    givenScenarios({ 'simulation-1': 'scenario-1' });
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a'], { inject_exercise: 'simulation-1' })], {
      'inject-1': [{ finding_id: 'e-1', finding_type: 'cve', finding_value: 'TLS-PQC-CLASSICAL-KEY-EXCHANGE', finding_asset: { asset_id: 'asset-a' } }],
    });
    mocks.getInjectStatusAllTraces.mockResolvedValue(report([reached('asset-a', 443, { hybrid_pqc: false, negotiated_group: 'x25519' })]));

    await sync();

    expect(states()).toEqual([
      'inject-1 sa-a no_hybrid_key_exchange:443 failed',
      'inject-1 sa-a legacy_protocol:443 passed',
      'inject-1 sa-a no_tls13:443 passed',
      'inject-1 sa-a ca_on_p256:443 passed',
      'inject-1 sa-a key_below_transition_floor:443 passed',
      'inject-1 sa-a weak_certificate:443 passed',
    ]);
    expect(writtenRows()).toEqual(expect.arrayContaining([expect.objectContaining({ sourceSimulationId: 'simulation-1', openaevScenarioId: 'scenario-1' })]));
    expect(mocks.markScopesEnumerated).toHaveBeenCalledWith(expect.objectContaining({
      pairs: [{ supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a' }, { supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a:443' }],
    }));
  });

  it('writes every run of the window that tested an asset, oldest first, as an occurrence of its checks', async () => {
    givenInjects([
      tlsPqcInject('inject-old', '2026-12-01T10:00:00Z', ['asset-a']),
      tlsPqcInject('inject-new', '2026-12-04T10:00:00Z', ['asset-a']),
    ], {
      'inject-old': [finding('a.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'])],
    });
    mocks.getInjectStatusAllTraces.mockResolvedValue(report([reached('asset-a', 443)]));

    await sync();

    expect(states()).toEqual(expect.arrayContaining(['inject-old sa-a no_tls13:443 failed', 'inject-new sa-a no_tls13:443 passed']));
  });

  it('leaves the checks of a port the latest run did not reach as they were', async () => {
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a'])], {
      'inject-1': [finding('a.example:8443: TLS handshake failed (no answer) [handshake failed]', ['asset-a'])],
    });
    mocks.getInjectStatusAllTraces.mockResolvedValue(report([reached('asset-a', 443), reached('asset-a', 8443, { reachable: false })]));
    mocks.findMisconfigurationObservedAtByScope.mockResolvedValue(new Map([['tls-pqc:asset-a:8443', new Date('2026-12-01T00:00:00Z')]]));

    await sync();

    expect(states().some((state) => state.includes(':8443'))).toBe(false);
    expect(mocks.markScopesEnumerated).toHaveBeenCalledWith(expect.objectContaining({
      pairs: [{ supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a' }, { supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a:443' }],
    }));
  });

  it('passes nothing on an OpenAEV that exposes no report, and closes the defects its latest run no longer reports on every port the asset holds', async () => {
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a'])], {
      'inject-1': [finding('a.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'])],
    });
    mocks.findMisconfigurationObservedAtByScope.mockResolvedValue(new Map([['tls-pqc:asset-a:8443', new Date('2026-12-01T00:00:00Z')]]));

    await sync();

    expect(states()).toEqual(['inject-1 sa-a no_tls13:443 failed']);
    expect(mocks.markScopesEnumerated).toHaveBeenCalledWith(expect.objectContaining({
      pairs: expect.arrayContaining([
        { supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a' },
        { supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a:8443' },
        { supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a:443' },
      ]),
    }));
  });

  it('leaves an asset its latest run did not test as it was, read from the run that last tested it', async () => {
    givenInjects([
      tlsPqcInject('inject-old', '2026-12-01T10:00:00Z', ['asset-a']),
      tlsPqcInject('inject-new', '2026-12-04T10:00:00Z', ['asset-a']),
    ], {});
    mocks.getAssetExecutionTraces.mockImplementation((_tenantId: string, injectId: string) => Promise.resolve(injectId === 'inject-new'
      ? [{ execution_status: 'WARNING', execution_message: 'a.example: not scanned, no hostname (target property hostname)' }]
      : [{ execution_status: 'EXECUTED', execution_message: 'a.example (asset a): post-quantum ready (a.example:443)' }]));
    mocks.getInjectStatusAllTraces.mockImplementation((_tenantId: string, injectId: string) => Promise.resolve(injectId === 'inject-old' ? report([reached('asset-a', 443)]) : {}));

    await sync();

    expect(states().every((state) => state.startsWith('inject-old'))).toBe(true);
    expect(states()).toContain('inject-old sa-a no_hybrid_key_exchange:443 passed');
  });

  it('keeps the cursor where it was when the traces cannot be read', async () => {
    const controller = new AbortController();
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a'])], {});
    mocks.getAssetExecutionTraces.mockImplementation(() => {
      controller.abort();
      return Promise.resolve([]);
    });

    await sync({ signal: controller.signal });

    expect(mocks.bulkUpsertEvidence).not.toHaveBeenCalled();
    expect(mocks.saveTlsPqcCursor).not.toHaveBeenCalled();
  });
});

describe('the control points of syncTlsPqcChecks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMocks();
  });

  const writtenScenarios = (): Array<string | null> => writtenRows().map((row) => row.openaevScenarioId);

  it('records the scenario of every finished simulation, with its tags, recurrence, injectors and last run, before the checks', async () => {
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
    expect(mocks.recordControlPoints.mock.invocationCallOrder[0]).toBeLessThan(mocks.findMisconfigurationObservedAtByScope.mock.invocationCallOrder[0]);
  });

  it('gives an atomic testing no scenario, and marks gone a recorded scenario OpenAEV no longer has', async () => {
    mocks.listLiveControlPointScenarios.mockResolvedValue(['scenario-deleted']);
    mocks.getScenario.mockRejectedValue(new OpenaevNotFoundError('gone'));
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a'])], {
      'inject-1': [finding('a.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'])],
    });

    await sync();

    expect(mocks.recordControlPoints).toHaveBeenCalledWith(expect.objectContaining({ controlPoints: [], goneScenarioIds: ['scenario-deleted'] }));
    expect(writtenScenarios()).toEqual([null]);
  });

  it('reads a verdict of a scenario OpenAEV did not answer for as a one-off test, and marks nothing gone', async () => {
    givenScenarios({ 'simulation-1': 'scenario-1' });
    mocks.getScenario.mockRejectedValue(new Error('timeout'));
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a'], { inject_exercise: 'simulation-1' })], {
      'inject-1': [finding('a.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'])],
    });

    await sync();

    expect(mocks.recordControlPoints).toHaveBeenCalledWith(expect.objectContaining({ controlPoints: [], goneScenarioIds: [] }));
    expect(writtenScenarios()).toEqual([null]);
  });
});
