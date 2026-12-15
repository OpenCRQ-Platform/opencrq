import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobContext } from '@app/module';

const mockPurgeExpiredRuns = vi.fn().mockResolvedValue({ runsDeleted: 0 });
const mockPurgeExpiredCrqRuns = vi.fn().mockResolvedValue({ runsDeleted: 0 });
const mockPurgeOutOfScope = vi.fn().mockResolvedValue(0);
const mockPurgeExpiredActivity = vi.fn().mockResolvedValue(0);
const mockPurgeUnobservedFindings = vi.fn<(params: { silentSince: () => Promise<Date | null>, signal: AbortSignal }) => Promise<unknown>>()
  .mockResolvedValue({ findings: 0, definitions: 0 });
const mockGetCrqIndicatorSettings = vi.fn().mockResolvedValue({ findingRetentionDays: 400 });
const mockLogWarn = vi.fn();
const mockLogErrorFromError = vi.fn();

const mockWithOrigin = vi.fn().mockReturnValue({
  jobs: { purgeExpiredRuns: mockPurgeExpiredRuns },
  crqIndicators: { purgeExpiredRuns: mockPurgeExpiredCrqRuns },
  cve: { purgeOutOfScope: mockPurgeOutOfScope },
  findingSources: { purgeExpiredActivity: mockPurgeExpiredActivity },
  supportingAssets: { purgeUnobservedFindings: mockPurgeUnobservedFindings },
  crqIndicatorSettings: { getCrqIndicatorSettings: mockGetCrqIndicatorSettings },
});

vi.mock('@app/module', () => ({
  allServiceDefinitions: [],
  createServices: vi.fn().mockReturnValue({ withOrigin: mockWithOrigin }),
  isRetentionShorterThanScreens: (days: number) => days < 367,
}));

vi.mock('../../engines/db', () => ({
  dbEngine: { db: {} },
}));

vi.mock('../../utils/logger', () => ({
  createLogger: vi.fn().mockReturnValue({ logTrace: vi.fn(), logWarn: mockLogWarn, logErrorFromError: mockLogErrorFromError }),
}));

const mockConfig = vi.fn();
vi.mock('../../config', () => ({
  config: mockConfig,
}));

const { jobsRetentionHandler } = await import('./retention-handler');

/** The delay getter the handler gave the finding purge, asked once. */
const silentSinceGiven = (): Promise<Date | null> => {
  const [[{ silentSince }]] = mockPurgeUnobservedFindings.mock.calls;
  return silentSince();
};

const TENANT_ID = 'tenant-abc';
const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-09-18T12:00:00.000Z').getTime();

const makeCtx = (overrides: Partial<JobContext> = {}): JobContext => ({
  jobId: 'job-1',
  tenantId: TENANT_ID,
  kind: 'jobs-retention',
  interactive: false,
  payload: {},
  attempt: 1,
  state: null,
  signal: new AbortController().signal,
  updateProgress: vi.fn(),
  saveStateSnapshot: vi.fn(),
  ...overrides,
});

describe('jobsRetentionHandler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mockPurgeExpiredRuns.mockClear();
    mockPurgeExpiredCrqRuns.mockClear();
    mockPurgeOutOfScope.mockClear();
    mockPurgeExpiredActivity.mockClear();
    mockPurgeUnobservedFindings.mockClear();
    mockGetCrqIndicatorSettings.mockClear();
    mockLogWarn.mockClear();
    mockLogErrorFromError.mockClear();
    mockWithOrigin.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns immediately without calling services when the signal is already aborted', async () => {
    const ctrl = new AbortController();
    ctrl.abort();

    await jobsRetentionHandler(makeCtx({ signal: ctrl.signal }));

    expect(mockPurgeExpiredRuns).not.toHaveBeenCalled();
    expect(mockPurgeExpiredCrqRuns).not.toHaveBeenCalled();
    expect(mockPurgeOutOfScope).not.toHaveBeenCalled();
  });

  it('purges the CRQ runs of the run tenant as of now', async () => {
    mockConfig.mockReturnValue({ jobs: { enabled: true, run_retention_days: 30 } });

    await jobsRetentionHandler(makeCtx());

    expect(mockPurgeExpiredCrqRuns).toHaveBeenCalledWith(new Date(NOW));
  });

  it('purges the calls of the pushed sources as of now, handing the run\'s signal down', async () => {
    mockConfig.mockReturnValue({ jobs: { enabled: true } });
    const ctx = makeCtx();

    await jobsRetentionHandler(ctx);

    expect(mockPurgeExpiredActivity).toHaveBeenCalledWith(new Date(NOW), ctx.signal);
  });

  it('stops before the pushed sources when the run is aborted during the CRQ purge', async () => {
    mockConfig.mockReturnValue({ jobs: { enabled: true } });
    const ctrl = new AbortController();
    mockPurgeExpiredCrqRuns.mockImplementationOnce(() => {
      ctrl.abort();
      return Promise.resolve({ runsDeleted: 0 });
    });

    await jobsRetentionHandler(makeCtx({ signal: ctrl.signal }));

    expect(mockPurgeExpiredActivity).not.toHaveBeenCalled();
  });

  it('purges the CVEs out of the tenant\'s scope, handing the run\'s signal down', async () => {
    mockConfig.mockReturnValue({ jobs: { enabled: true } });
    const ctx = makeCtx();

    await jobsRetentionHandler(ctx);

    expect(mockPurgeOutOfScope).toHaveBeenCalledWith(ctx.signal);
  });

  it('purges the findings silent for longer than the tenant\'s delay, before the CVEs', async () => {
    mockConfig.mockReturnValue({ jobs: { enabled: true } });
    const ctx = makeCtx();

    await jobsRetentionHandler(ctx);

    expect(mockPurgeUnobservedFindings).toHaveBeenCalledWith({ silentSince: expect.any(Function), signal: ctx.signal });
    expect(await silentSinceGiven()).toEqual(new Date(NOW - 400 * DAY_MS));
    expect(mockPurgeUnobservedFindings.mock.invocationCallOrder[0]).toBeLessThan(mockPurgeOutOfScope.mock.invocationCallOrder[0]);
    expect(mockLogWarn).not.toHaveBeenCalled();
  });

  it('reads the delay again each time the purge asks, and answers null once it is turned off', async () => {
    mockConfig.mockReturnValue({ jobs: { enabled: true } });
    await jobsRetentionHandler(makeCtx());

    mockGetCrqIndicatorSettings.mockResolvedValueOnce({ findingRetentionDays: 500 });
    expect(await silentSinceGiven()).toEqual(new Date(NOW - 500 * DAY_MS));
    mockGetCrqIndicatorSettings.mockResolvedValueOnce({ findingRetentionDays: null });
    expect(await silentSinceGiven()).toBeNull();
    expect(mockPurgeOutOfScope).toHaveBeenCalled();
  });

  it.each([[90, true], [366, true], [367, false]])('warns for a delay of %i days: %s', async (days, warned) => {
    mockConfig.mockReturnValue({ jobs: { enabled: true } });
    mockGetCrqIndicatorSettings.mockResolvedValue({ findingRetentionDays: days });

    await jobsRetentionHandler(makeCtx());

    expect(mockLogWarn).toHaveBeenCalledTimes(warned ? 1 : 0);
    expect(await silentSinceGiven()).toEqual(new Date(NOW - days * DAY_MS));
    mockGetCrqIndicatorSettings.mockResolvedValue({ findingRetentionDays: 400 });
  });

  it('stops before the CVEs when the run is aborted during the finding purge', async () => {
    mockConfig.mockReturnValue({ jobs: { enabled: true } });
    const ctrl = new AbortController();
    mockPurgeUnobservedFindings.mockImplementationOnce(() => {
      ctrl.abort();
      return Promise.resolve({ findings: 0, definitions: 0 });
    });

    await jobsRetentionHandler(makeCtx({ signal: ctrl.signal }));

    expect(mockPurgeOutOfScope).not.toHaveBeenCalled();
  });

  it('still purges the CVEs when the finding purge fails, then fails the run with its error', async () => {
    mockConfig.mockReturnValue({ jobs: { enabled: true } });
    const failure = new Error('purge failed');
    mockPurgeUnobservedFindings.mockRejectedValueOnce(failure);

    await expect(jobsRetentionHandler(makeCtx())).rejects.toBe(failure);

    expect(mockPurgeOutOfScope).toHaveBeenCalledOnce();
    expect(mockLogErrorFromError).toHaveBeenCalledWith(failure, expect.any(String), { tenantId: TENANT_ID });
  });

  it('computes the bound from the configured retention days', async () => {
    mockConfig.mockReturnValue({ jobs: { enabled: true, run_retention_days: 30 } });

    await jobsRetentionHandler(makeCtx());

    expect(mockPurgeExpiredRuns).toHaveBeenCalledWith(TENANT_ID, {
      runOlderThan: new Date(NOW - 30 * DAY_MS),
    });
  });

  it('falls back to the default retention days when the config carries none', async () => {
    mockConfig.mockReturnValue({ jobs: undefined });

    await jobsRetentionHandler(makeCtx());

    expect(mockPurgeExpiredRuns).toHaveBeenCalledWith(TENANT_ID, {
      runOlderThan: new Date(NOW - 30 * DAY_MS),
    });
  });

  it('uses a job origin scoped to the run tenant and kind', async () => {
    mockConfig.mockReturnValue({ jobs: { enabled: true, run_retention_days: 30 } });

    await jobsRetentionHandler(makeCtx({ interactive: true }));

    expect(mockWithOrigin).toHaveBeenCalledWith({
      type: 'job',
      tenantId: TENANT_ID,
      jobKind: 'jobs-retention',
      interactive: true,
    });
  });
});
