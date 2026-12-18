import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObservationMessage, TlsPqcReadingState } from '@app/module';
import type { OpenaevInjectDetail, OpenaevInjectFinding } from './openaev-tls-pqc';
import type { OpenaevTlsPqcClient } from './openaev-tls-pqc-client';
import type { TlsPqcPhaseServices } from './openaev-tls-pqc-phase';
import { OpenaevNotFoundError } from './openaev-api-client';
import { openaevLinker } from './openaev-mapping-utils';
import { syncTlsPqcChecks } from './openaev-tls-pqc-phase';

const { logWarn, logFromError } = vi.hoisted(() => ({ logWarn: vi.fn(), logFromError: vi.fn() }));
vi.mock('../../utils/logger', () => ({
  createLogger: () => ({ logTrace: vi.fn(), logWarn, logFromError }),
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
  getSimulation: vi.fn(),
  getTlsPqcState: vi.fn(),
  saveTlsPqcState: vi.fn(),
  recordCheckRuns: vi.fn(),
  ensureInventory: vi.fn(),
  applyObservations: vi.fn(),
  applyStatement: vi.fn(),
  findMisconfigurationObservedAtByScope: vi.fn(),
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
} as unknown as OpenaevTlsPqcClient;

const svc: TlsPqcPhaseServices = {
  openaevConnector: {
    getTlsPqcState: mocks.getTlsPqcState,
    saveTlsPqcState: mocks.saveTlsPqcState,
    recordCheckRuns: mocks.recordCheckRuns,
  },
  supportingAssets: {
    applyObservations: mocks.applyObservations,
    applyStatement: mocks.applyStatement,
    findMisconfigurationObservedAtByScope: mocks.findMisconfigurationObservedAtByScope,
  },
};

const sync = (overrides: { signal?: AbortSignal, assetIdMap?: Map<string, string> } = {}) => syncTlsPqcChecks({
  client,
  svc,
  linkTo: openaevLinker('https://openaev.example.com', 'oa-tenant-1'),
  connectorId: 'connector-1',
  openaevTenantId: 'oa-tenant-1',
  assetIdMap: overrides.assetIdMap ?? new Map([['asset-a', 'sa-a'], ['asset-b', 'sa-b']]),
  ensureInventory: mocks.ensureInventory,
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
  mocks.getTlsPqcState.mockResolvedValue(null);
  mocks.ensureInventory.mockResolvedValue(null);
  mocks.findMisconfigurationObservedAtByScope.mockResolvedValue(new Map());
  mocks.applyObservations.mockResolvedValue([]);
  mocks.recordCheckRuns.mockResolvedValue(undefined);
};

const readingState = (overrides: Partial<TlsPqcReadingState> = {}): TlsPqcReadingState => ({ cursor: '2026-12-04T00:00:00.000Z', leftOutInjectIds: [], refusedAssetIds: [], inventoryAskedAt: null, ...overrides });
const savedState = (): TlsPqcReadingState | undefined => mocks.saveTlsPqcState.mock.calls.at(-1)?.[0];

const writtenRows = (): Array<ObservationMessage> => mocks.applyObservations.mock.calls.flatMap(([, messages]: Array<Array<ObservationMessage>>) => messages);
const injectOf = (inject: string) => expect.objectContaining({ provenance: { link: expect.stringMatching(new RegExp(`/${inject}$`)) } });
const injectIdOf = (row: ObservationMessage) => row.provenance?.link?.split('/').pop();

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

    expect(writtenRows()).toEqual([expect.objectContaining({ asset: { assetId: 'sa-a' }, id: 'asset-a:tls-pqc:no_tls13:443', metadata: [{ label: 'Port', value: 443, type: 'number' }], provenance: { link: 'https://openaev.example.com/oa-tenant-1/admin/atomic_testings/inject-1' } })]);
  });

  it('skips a finding on an asset OpenCRQ does not know, and one on a target with no asset', async () => {
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-unknown'])], {
      'inject-1': [
        finding('u.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-unknown']),
        finding('manual.example:443: TLS 1.3 not supported [no TLS 1.3]', []),
      ],
    });

    await sync();

    expect(mocks.applyObservations).not.toHaveBeenCalled();
    expect(mocks.applyStatement).not.toHaveBeenCalled();
  });

  describe('an asset OpenCRQ does not know', () => {
    const NO_TLS13 = (host: string) => `${host}:443: TLS 1.3 not supported [no TLS 1.3]`;
    const DAY_AGO = new Date(NOW.getTime() - 24 * 60 * 60 * 1000);

    it('runs the inventory once, and files the result on the asset the inventory adds', async () => {
      givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-new'])], { 'inject-1': [finding(NO_TLS13('n.example'), ['asset-new'])] });
      mocks.ensureInventory.mockResolvedValue(new Map([['asset-new', 'sa-new']]));

      await sync();

      expect(mocks.ensureInventory).toHaveBeenCalledOnce();
      expect(writtenRows()).toEqual([expect.objectContaining({ asset: { assetId: 'sa-new' }, id: 'asset-new:tls-pqc:no_tls13:443' })]);
      expect(savedState()).toEqual({ connectorId: 'connector-1', openaevTenantId: 'oa-tenant-1', ...readingState({ cursor: NOW.toISOString(), inventoryAskedAt: NOW }) });
    });

    it('runs no inventory when every asset is known', async () => {
      givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a'])], {});

      await sync();

      expect(mocks.ensureInventory).not.toHaveBeenCalled();
    });

    it('files the other assets of a run whose asset stays unknown, moves the cursor on, and remembers the run', async () => {
      givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a', 'asset-new'])], {
        'inject-1': [finding(NO_TLS13('a.example'), ['asset-a']), finding(NO_TLS13('n.example'), ['asset-new'])],
      });

      await sync();

      expect(writtenRows()).toEqual([expect.objectContaining({ asset: { assetId: 'sa-a' } })]);
      expect(savedState()).toMatchObject({ cursor: NOW.toISOString(), leftOutInjectIds: ['inject-1'], refusedAssetIds: ['asset-new'], inventoryAskedAt: NOW });
    });

    it('reads a remembered run again by id, names its simulation, files it once its asset is known, and forgets it', async () => {
      mocks.getTlsPqcState.mockResolvedValue(readingState({ leftOutInjectIds: ['inject-1'], refusedAssetIds: ['asset-new'], inventoryAskedAt: DAY_AGO }));
      mocks.getInject.mockResolvedValue(tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-new'], { inject_exercise: 'simulation-1' }));
      mocks.searchInjectFindings.mockResolvedValue(page([finding(NO_TLS13('n.example'), ['asset-new'])]));
      mocks.getSimulation.mockResolvedValue({ exercise_id: 'simulation-1', exercise_name: 'Weekly TLS run' });
      mocks.ensureInventory.mockResolvedValue(new Map([['asset-new', 'sa-new']]));

      await sync();

      expect(writtenRows()).toEqual([expect.objectContaining({ asset: { assetId: 'sa-new' }, provenance: { link: 'https://openaev.example.com/oa-tenant-1/admin/simulations/simulation-1/injects/inject-1' } })]);
      expect(savedState()).toMatchObject({ leftOutInjectIds: [], refusedAssetIds: [] });
    });

    it('does not write again, on an asset already known, the run it reads again for another one', async () => {
      mocks.getTlsPqcState.mockResolvedValue(readingState({ leftOutInjectIds: ['inject-1'], refusedAssetIds: ['asset-new'], inventoryAskedAt: NOW }));
      mocks.getInject.mockResolvedValue(tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a', 'asset-new']));
      mocks.searchInjectFindings.mockResolvedValue(page([finding(NO_TLS13('a.example'), ['asset-a'])]));
      mocks.findMisconfigurationObservedAtByScope.mockResolvedValue(new Map([['tls-pqc:asset-a', new Date('2026-12-04T10:00:00Z')]]));

      await sync();

      expect(mocks.applyObservations).not.toHaveBeenCalled();
      expect(mocks.applyStatement).not.toHaveBeenCalled();
      expect(savedState()).toMatchObject({ leftOutInjectIds: ['inject-1'] });
    });

    it('asks for no inventory within a day for assets an inventory left unknown, but does for an asset never refused, and again after a day', async () => {
      givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-new'])], {});
      const askedAt = new Date(NOW.getTime() - 60 * 60 * 1000);

      mocks.getTlsPqcState.mockResolvedValue(readingState({ cursor: null, refusedAssetIds: ['asset-new'], inventoryAskedAt: askedAt }));
      await sync();
      expect(mocks.ensureInventory).not.toHaveBeenCalled();
      expect(savedState()).toMatchObject({ refusedAssetIds: ['asset-new'], inventoryAskedAt: askedAt });

      mocks.getTlsPqcState.mockResolvedValue(readingState({ cursor: null, refusedAssetIds: ['asset-other'], inventoryAskedAt: askedAt }));
      await sync();
      expect(mocks.ensureInventory).toHaveBeenCalledOnce();

      mocks.getTlsPqcState.mockResolvedValue(readingState({ cursor: null, refusedAssetIds: ['asset-new'], inventoryAskedAt: DAY_AGO }));
      await sync();
      expect(mocks.ensureInventory).toHaveBeenCalledTimes(2);
    });

    it('files the known assets when the inventory fails, and remembers the rest without counting it refused', async () => {
      givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a', 'asset-new'])], {
        'inject-1': [finding(NO_TLS13('a.example'), ['asset-a'])],
      });
      mocks.ensureInventory.mockRejectedValue(new Error('OpenAEV answered 502'));

      await sync();

      expect(logFromError).toHaveBeenCalledOnce();
      expect(writtenRows()).toEqual([expect.objectContaining({ asset: { assetId: 'sa-a' } })]);
      expect(savedState()).toMatchObject({ leftOutInjectIds: ['inject-1'], refusedAssetIds: [], inventoryAskedAt: null });
    });

    it('forgets, with one log line, a remembered run older than thirty days', async () => {
      mocks.getTlsPqcState.mockResolvedValue(readingState({ leftOutInjectIds: ['inject-old'], refusedAssetIds: ['asset-new'], inventoryAskedAt: NOW }));
      mocks.getInject.mockResolvedValue(tlsPqcInject('inject-old', '2026-11-01T10:00:00Z', ['asset-new']));

      await sync();

      expect(logWarn).toHaveBeenCalledWith(expect.stringContaining('longer than the lookback'), { openaevTenantId: 'oa-tenant-1', runs: 1 });
      expect(savedState()).toMatchObject({ leftOutInjectIds: [] });
    });

    it('forgets a remembered run once a newer run names the same unknown asset, and a run gone from OpenAEV', async () => {
      mocks.getTlsPqcState.mockResolvedValue(readingState({ leftOutInjectIds: ['inject-gone', 'inject-old'], refusedAssetIds: ['asset-new'], inventoryAskedAt: NOW }));
      mocks.searchAtomicTestings.mockResolvedValue(page([{ inject_id: 'inject-new', inject_type: 'openaev_tls_pqc', inject_updated_at: '2026-12-05T00:00:00Z' }]));
      const injects = [tlsPqcInject('inject-old', '2026-12-01T10:00:00Z', ['asset-new']), tlsPqcInject('inject-new', '2026-12-05T00:00:00Z', ['asset-new'])];
      mocks.getInject.mockImplementation((_tenantId: string, injectId: string) => {
        const inject = injects.find((candidate) => candidate.inject_id === injectId);
        return inject ? Promise.resolve(inject) : Promise.reject(new OpenaevNotFoundError('gone'));
      });

      await sync();

      expect(savedState()).toMatchObject({ leftOutInjectIds: ['inject-new'] });
    });

    it('remembers at most three hundred runs, the oldest dropped first', async () => {
      const injects = Array.from({ length: 302 }, (_, index) => tlsPqcInject(`inject-${index}`, new Date(Date.UTC(2026, 11, 1) + index * 60_000).toISOString(), [`asset-new-${index}`]));
      givenInjects(injects, {});

      await sync();

      const remembered = savedState()?.leftOutInjectIds ?? [];
      expect(remembered).toHaveLength(300);
      expect(remembered[0]).toBe('inject-2');
      expect(logWarn).toHaveBeenCalledWith(expect.stringContaining('the oldest first'), { openaevTenantId: 'oa-tenant-1', runs: 2 });
    });

    it('keeps the state where it was when the inventory is cut short', async () => {
      const controller = new AbortController();
      givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-new'])], {});
      mocks.ensureInventory.mockImplementation(() => {
        controller.abort();
        return Promise.resolve(new Map());
      });

      await sync({ signal: controller.signal });

      expect(mocks.saveTlsPqcState).not.toHaveBeenCalled();
    });
  });

  it('reads once a run both an atomic testing and a simulation list', async () => {
    mocks.searchAtomicTestings.mockResolvedValue(page([{ inject_id: 'inject-1', inject_type: 'openaev_tls_pqc', inject_updated_at: '2026-12-04T00:00:00Z' }]));
    mocks.searchFinishedSimulations.mockResolvedValue(page([{ exercise_id: 'simulation-1', exercise_updated_at: '2026-12-04T00:00:00Z' }]));
    mocks.searchSimulationInjects.mockResolvedValue(page([{ inject_id: 'inject-1', inject_type: 'openaev_tls_pqc' }]));
    mocks.getInject.mockResolvedValue(tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a']));
    mocks.searchInjectFindings.mockResolvedValue(page([finding('a.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'])]));

    await sync();

    expect(mocks.getInject).toHaveBeenCalledOnce();
    expect(mocks.applyObservations).toHaveBeenCalledOnce();
  });

  it('writes the checks, then sends the statement of each asset its latest check targeted, dated before the writes', async () => {
    const order: Array<string> = [];
    const startedAt = new Date();
    mocks.applyObservations.mockImplementation(() => {
      order.push('write');
      return Promise.resolve([]);
    });
    mocks.applyStatement.mockImplementation(() => {
      order.push('statement');
      return Promise.resolve();
    });
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a', 'asset-b'])], {
      'inject-1': [finding('a.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'])],
    });

    await sync();

    expect(order).toEqual(['write', 'statement']);
    expect(mocks.applyStatement).toHaveBeenCalledWith(expect.objectContaining({
      connectorId: 'connector-1',
      pairs: expect.arrayContaining([{ supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a' }, { supportingAssetId: 'sa-b', scope: 'tls-pqc:asset-b' }]),
      reason: expect.any(String),
    }));
    expect(mocks.applyStatement.mock.calls[0][0].asOf.getTime()).toBeGreaterThanOrEqual(startedAt.getTime());
  });

  it('closes what the latest run of an asset no longer reports, an older run of the window being one more occurrence', async () => {
    givenInjects([
      tlsPqcInject('inject-old', '2026-12-01T10:00:00Z', ['asset-a']),
      tlsPqcInject('inject-new', '2026-12-04T10:00:00Z', ['asset-a']),
    ], {
      'inject-old': [finding('a.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'])],
    });

    await sync();

    expect(writtenRows()).toEqual([expect.objectContaining({ id: expect.stringContaining(':tls-pqc:no_tls13:'), provenance: { link: expect.stringMatching(/\/inject-old$/) } })]);
    expect(mocks.applyStatement).toHaveBeenCalledWith(expect.objectContaining({
      pairs: [{ supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a' }, { supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a:443' }],
    }));
  });

  it('sends each run of the window as its own messages, oldest first, so every run is one more result of its checks', async () => {
    givenInjects([
      tlsPqcInject('inject-new', '2026-12-04T10:00:00Z', ['asset-a']),
      tlsPqcInject('inject-old', '2026-12-01T10:00:00Z', ['asset-a']),
    ], {
      'inject-new': [finding('a.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'])],
      'inject-old': [finding('a.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'])],
    });
    mocks.applyObservations.mockResolvedValue([{ answer: { outcome: 'ignored', reason: 'older' } }]);

    await sync();

    expect(mocks.applyObservations).toHaveBeenCalledTimes(2);
    expect(mocks.applyObservations).toHaveBeenNthCalledWith(1, 'connector-1', [injectOf('inject-old')]);
    expect(mocks.applyObservations).toHaveBeenNthCalledWith(2, 'connector-1', [injectOf('inject-new')]);
  });

  it('reaches an asset through the group the check targeted', async () => {
    mocks.listAssetGroups.mockResolvedValue([{ asset_group_id: 'group-1', asset_group_name: 'Edge', asset_group_assets: ['asset-b'], asset_group_dynamic_assets: [] }]);
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', [], { inject_asset_groups: ['group-1'] })], {});

    await sync();

    expect(mocks.applyStatement).toHaveBeenCalledWith(expect.objectContaining({ pairs: [{ supportingAssetId: 'sa-b', scope: 'tls-pqc:asset-b' }] }));
  });

  it('does not read a check as the latest of an asset that already holds a newer one', async () => {
    mocks.findMisconfigurationObservedAtByScope.mockResolvedValue(new Map([['tls-pqc:asset-a', new Date('2026-12-05T00:00:00Z')]]));
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a'])], {
      'inject-1': [finding('a.example:443: TLS 1.3 not supported [no TLS 1.3]', ['asset-a'])],
    });

    await sync();

    expect(mocks.applyStatement).not.toHaveBeenCalled();
    expect(mocks.applyObservations).not.toHaveBeenCalled();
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

    expect(mocks.applyStatement).not.toHaveBeenCalled();
    expect(mocks.saveTlsPqcState).toHaveBeenCalledOnce();
  });

  it('resumes where the last completed reading started, and records where this one started', async () => {
    mocks.getTlsPqcState.mockResolvedValue(readingState());
    mocks.searchAtomicTestings.mockResolvedValue(page([
      { inject_id: 'inject-new', inject_type: 'openaev_tls_pqc', inject_updated_at: '2026-12-04T06:00:00Z' },
      { inject_id: 'inject-old', inject_type: 'openaev_tls_pqc', inject_updated_at: '2026-12-03T06:00:00Z' },
    ]));
    mocks.getInject.mockResolvedValue(tlsPqcInject('inject-new', '2026-12-04T06:00:00Z', ['asset-a']));

    await sync();

    expect(mocks.getInject.mock.calls).toEqual([['oa-tenant-1', 'inject-new']]);
    expect(savedState()).toMatchObject({ cursor: NOW.toISOString() });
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

    expect(mocks.saveTlsPqcState).not.toHaveBeenCalled();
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
    .map((row) => `${injectIdOf(row)} ${'assetId' in row.asset ? row.asset.assetId : ''} ${row.id.split(':')[2]}:${row.metadata?.find((entry) => entry.label === 'Port')?.value ?? ''} ${row.result === 'pass' ? 'passed' : 'failed'}`);

  it('writes every check of every port the report proves tested, failed where the run reported its defect, with its run', async () => {
    mocks.searchFinishedSimulations.mockResolvedValue(page([{ exercise_id: 'simulation-1', exercise_name: 'Weekly TLS run', exercise_updated_at: '2026-12-04T00:00:00Z' }]));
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
    expect(writtenRows()).toEqual(expect.arrayContaining([expect.objectContaining({ provenance: { link: 'https://openaev.example.com/oa-tenant-1/admin/simulations/simulation-1/injects/inject-1' } })]));
    expect(mocks.applyStatement).toHaveBeenCalledWith(expect.objectContaining({
      pairs: [{ supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a' }, { supportingAssetId: 'sa-a', scope: 'tls-pqc:asset-a:443' }],
    }));
  });

  it('records the inject and simulation of each run for each asset it tested, before its rows are written', async () => {
    givenInjects([tlsPqcInject('inject-1', '2026-12-04T10:00:00Z', ['asset-a'], { inject_exercise: 'simulation-1' })], {
      'inject-1': [{ finding_id: 'e-1', finding_type: 'cve', finding_value: 'TLS-PQC-CLASSICAL-KEY-EXCHANGE', finding_asset: { asset_id: 'asset-a' } }],
    });
    mocks.getInjectStatusAllTraces.mockResolvedValue(report([reached('asset-a', 443)]));

    await sync();

    expect(mocks.recordCheckRuns).toHaveBeenCalledWith({
      connectorId: 'connector-1',
      runs: [{ supportingAssetId: 'sa-a', injectId: 'inject-1', simulationId: 'simulation-1' }],
    });
    expect(mocks.recordCheckRuns.mock.invocationCallOrder[0]).toBeLessThan(mocks.applyObservations.mock.invocationCallOrder[0]);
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
    expect(mocks.applyStatement).toHaveBeenCalledWith(expect.objectContaining({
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
    expect(mocks.applyStatement).toHaveBeenCalledWith(expect.objectContaining({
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

    expect(mocks.applyObservations).not.toHaveBeenCalled();
    expect(mocks.saveTlsPqcState).not.toHaveBeenCalled();
  });
});
