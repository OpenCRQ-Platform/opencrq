import { executeJob } from '@app/back/src/engines/job-runtime/execution-loop';
import { HandlerRegistry } from '@app/back/src/engines/job-runtime/handler-registry';
import { deferralPolicyFor } from '@app/module';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../setup/db';
import { getWorkerDbName, pgConfig } from '../../setup/pg-config';
import { createTenantWithAdmin } from '../../helpers/factories';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

// The execution loop reaches the backend config through its logger, which the shared setup stubs.
vi.mock('../../../../back/src/config', () => ({
  config: () => ({ postgres: { ...pgConfig, database: getWorkerDbName() } }),
  pmConfig: {},
  getProcessName: () => 'test',
}));

const services = createTestServices(db);
const system = () => services.withOrigin({ type: 'system' });

const KIND = 'shutdown-release-test-job';
const STOPPING_WORKER = 'shutdown-release-stopping-worker';
const OTHER_WORKER = 'shutdown-release-other-worker';

/**
 * A stopping worker aborts its runs, but a handler keeps writing until it honours the abort. Its job
 * must not be claimable by another worker before then, or two runs of the same job write side by side.
 */
describe('a run preempted by the worker stopping', () => {
  let tenantId: string;

  beforeEach(async () => {
    await truncateAllTables(db);
    tenantId = (await createTenantWithAdmin(services)).tenantId;
  });

  const startRun = async (releaseSettleGraceMs: number, releaseHoldMs?: number) => {
    const { jobId } = await system().jobs.enqueueJob({ kind: KIND, tenantId, payload: {} });
    let settleHandler = (): void => {};
    let handlerStarted = (): void => {};
    const started = new Promise<void>((resolve) => {
      handlerStarted = resolve;
    });
    const registry = new HandlerRegistry();
    registry.register(KIND, () => new Promise<void>((resolve) => {
      settleHandler = resolve;
      handlerStarted();
    }));
    const claimed = await system().jobs.claimNext(STOPPING_WORKER, [KIND], 30_000, []);
    const engine = new AbortController();
    const run = executeJob({
      job: claimed!,
      workerId: STOPPING_WORKER,
      jobsService: system().jobs,
      handlerRegistry: registry,
      engineSignal: engine.signal,
      deferralPolicy: deferralPolicyFor(1_000),
      releaseSettleGraceMs,
      releaseHoldMs,
    });
    await started;
    engine.abort();
    return { jobId, run, settleHandler: () => settleHandler() };
  };

  it('should keep the job from another worker until its handler has settled', async () => {
    const { jobId, run, settleHandler } = await startRun(10_000);

    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await system().jobs.claimNext(OTHER_WORKER, [KIND], 30_000, [])).toBeUndefined();

    settleHandler();
    await run;
    const reclaimed = await system().jobs.claimNext(OTHER_WORKER, [KIND], 30_000, []);
    expect(reclaimed?.id).toBe(jobId);
    expect(reclaimed?.attempt).toBe(1);
  });

  it('should hold the job from every worker when its handler outlives the grace, then hand it on without an attempt spent', async () => {
    const { jobId, run, settleHandler } = await startRun(50, 2_000);

    await run;
    expect(await system().jobs.claimNext(OTHER_WORKER, [KIND], 30_000, [])).toBeUndefined();
    const [held] = (await system().jobs.listJobs({ tenantId, kind: KIND })).filter((job) => job.id === jobId);
    expect(held.status).toBe('queued');

    await new Promise((resolve) => setTimeout(resolve, 2_200));
    const reclaimed = await system().jobs.claimNext(OTHER_WORKER, [KIND], 30_000, []);
    expect(reclaimed?.id).toBe(jobId);
    expect(reclaimed?.attempt).toBe(1);
    settleHandler();
  });
});
