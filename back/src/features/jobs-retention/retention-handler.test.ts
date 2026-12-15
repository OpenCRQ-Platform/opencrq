import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobContext } from '@app/module';

const mockPurgeExpiredRuns = vi.fn().mockResolvedValue({ runsDeleted: 0 });
const mockPurgeExpiredCrqRuns = vi.fn().mockResolvedValue({ runsDeleted: 0 });
const mockPurgeOutOfScope = vi.fn().mockResolvedValue(0);
const mockPurgeExpiredActivity = vi.fn().mockResolvedValue(0);
const mockPurgeUnobservedFindings = vi.fn().mockResolvedValue({ findings: 0, definitions: 0 });
const mockGetCrqIndicatorSettings = vi.fn().mockResolvedValue({ findingRetentionDays: 400 });
const mockLogWarn = vi.fn();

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
  isRetentionShorterThanScreens: (days: number) => days < 365,
}));

vi.mock('../../engines/db', () => ({
  dbEngine: { db: {} },
}));

vi.mock('../../utils/logger', () => ({
  createLogger: vi.fn().mockReturnValue({ logTrace: vi.fn(), logWarn: mockLogWarn, logFromError: vi.fn() }),
}));

const mockConfig = vi.fn();
vi.mock('../../config', () => ({
  config: mockConfig,
}));

const { jobsRetentionHandler } = await import('./retention-handler');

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

    expect(mockPurgeUnobservedFindings).toHaveBeenCalledWith({ silentSince: new Date(NOW - 400 * DAY_MS), signal: ctx.signal });
    expect(mockPurgeUnobservedFindings.mock.invocationCallOrder[0]).toBeLessThan(mockPurgeOutOfScope.mock.invocationCallOrder[0]);
    expect(mockLogWarn).not.toHaveBeenCalled();
  });

  it('purges no finding when the tenant turned the purge off, and still purges the CVEs', async () => {
    mockConfig.mockReturnValue({ jobs: { enabled: true } });
    mockGetCrqIndicatorSettings.mockResolvedValueOnce({ findingRetentionDays: null });

    await jobsRetentionHandler(makeCtx());

    expect(mockPurgeUnobservedFindings).not.toHaveBeenCalled();
    expect(mockPurgeOutOfScope).toHaveBeenCalled();
  });

  it('warns when the delay is shorter than the screens look back', async () => {
    mockConfig.mockReturnValue({ jobs: { enabled: true } });
    mockGetCrqIndicatorSettings.mockResolvedValueOnce({ findingRetentionDays: 90 });

    await jobsRetentionHandler(makeCtx());

    expect(mockLogWarn).toHaveBeenCalledOnce();
    expect(mockPurgeUnobservedFindings).toHaveBeenCalledWith(expect.objectContaining({ silentSince: new Date(NOW - 90 * DAY_MS) }));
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
