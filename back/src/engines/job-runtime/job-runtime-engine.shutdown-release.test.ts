import type { ClaimedJob, ReleaseOutcome } from '@app/module';
import type * as AppModule from '@app/module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as LoggerModule from '../../utils/logger';
import { JOB_RELEASE_HOLD_MS, JOB_RELEASE_SETTLE_MS } from '../../utils/shutdown-budget';
import { listEngines } from '../engines-manager';
import { jobRuntimeEngine } from './job-runtime-engine';

const mocks = vi.hoisted(() => ({
  claimNext: vi.fn(),
  releaseClaim: vi.fn(),
  logWarn: vi.fn(),
}));

vi.mock('../../utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof LoggerModule>();
  return {
    ...actual,
    createLogger: (...args: Parameters<typeof actual.createLogger>) => ({ ...actual.createLogger(...args), logWarn: mocks.logWarn }),
  };
});

vi.mock('../../config', () => ({
  config: vi.fn(() => ({
    jobs: { enabled: true, max_concurrent: 1, polling_fallback_ms: 3_600_000, heartbeat_interval_ms: 3_600_000, log_retention_runs: 5 },
    recompute: { debounce_cap_ms: 300_000 },
  })),
  pmConfig: { inDev: false },
  getProcessName: vi.fn(() => 'test'),
}));

vi.mock('../db', () => ({ dbEngine: { db: {}, pool: {} } }));

vi.mock('@app/module', async (importOriginal) => ({
  ...await importOriginal<typeof AppModule>(),
  createServices: () => ({
    withOrigin: () => ({
      jobs: {
        claimNext: mocks.claimNext,
        releaseClaim: mocks.releaseClaim,
        renewLease: vi.fn().mockResolvedValue(undefined),
        isAbortRequested: vi.fn().mockResolvedValue(false),
        answerAbsorbedAsk: vi.fn().mockResolvedValue(undefined),
        reapOrphans: vi.fn().mockResolvedValue(undefined),
      },
      jobLogs: { trimToRecentRuns: vi.fn().mockResolvedValue(undefined) },
      workers: { heartbeat: vi.fn().mockResolvedValue(undefined) },
    }),
  }),
}));

vi.mock('./listen-notify-listener', () => ({
  startListenNotifyListener: vi.fn(() => new Promise<void>(() => {})),
}));

const claimedJob = (kind: string): ClaimedJob => ({
  id: 'job-1',
  tenantId: 'tenant-1',
  kind,
  payload: {},
  attempt: 1,
  maxAttempts: 3,
  maxRuntimeMs: 3_600_000,
  bounded: true,
  stateSnapshot: null,
  processedTotal: 0,
  expectedTotal: null,
  leasedUntil: new Date(Date.now() + 30_000),
  triggeredBy: 'system',
  triggeredById: null,
  interactive: false,
});

/** Starts the engine on one claimed job of `kind`, and returns how to stop it as the process does. */
const startEngineOn = async (kind: string) => {
  mocks.claimNext.mockResolvedValueOnce(claimedJob(kind)).mockResolvedValue(null);
  const engine = listEngines().find(({ key }) => key === 'job-runtime');
  const controller = new AbortController();
  const handler = await engine!.start(controller.signal);
  await handler.onEnginesStarted?.();
  await vi.advanceTimersByTimeAsync(0);
  let drained = false;
  const stop = () => {
    controller.abort();
    void handler.onEnginesStopping?.()?.then(() => {
      drained = true;
    });
  };
  return { stop, drained: () => drained };
};

describe('a job preempted by the worker stopping, through the engine', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.claimNext.mockReset();
    mocks.releaseClaim.mockReset();
    mocks.logWarn.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should keep the shutdown drain waiting until the job is released', async () => {
    let settleHandler = (): void => {};
    jobRuntimeEngine.registerHandler('settling-job', () => new Promise<void>((resolve) => {
      settleHandler = resolve;
    }), {});
    let completeRelease = (): void => {};
    mocks.releaseClaim.mockReturnValue(new Promise<ReleaseOutcome>((resolve) => {
      completeRelease = () => resolve({ outcome: 'released' });
    }));
    const { stop, drained } = await startEngineOn('settling-job');

    stop();
    settleHandler();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(mocks.releaseClaim).toHaveBeenCalledWith('job-1', expect.any(String));
    expect(drained()).toBe(false);

    completeRelease();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(drained()).toBe(true);
  });

  it('should log the held release of a job whose handler outlives the grace', async () => {
    jobRuntimeEngine.registerHandler('stubborn-job', () => new Promise<void>(() => {}), {});
    mocks.releaseClaim.mockResolvedValue({ outcome: 'released' });
    const { stop } = await startEngineOn('stubborn-job');

    stop();
    await vi.advanceTimersByTimeAsync(JOB_RELEASE_SETTLE_MS);

    expect(mocks.releaseClaim).toHaveBeenCalledWith('job-1', expect.any(String), { holdMs: JOB_RELEASE_HOLD_MS });
    expect(mocks.logWarn).toHaveBeenCalledWith(
      'Handler still running at shutdown, job released for after this process has stopped',
      { jobId: 'job-1', kind: 'stubborn-job', holdMs: JOB_RELEASE_HOLD_MS },
    );
  });
});
