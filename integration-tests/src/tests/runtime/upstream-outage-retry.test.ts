import { executeJob } from '@app/back/src/engines/job-runtime/execution-loop';
import type { JobRegistrationOptions } from '@app/back/src/engines/job-runtime/handler-registry';
import { HandlerRegistry } from '@app/back/src/engines/job-runtime/handler-registry';
import type { JobHandler } from '@app/module';
import { deferralPolicyFor, jobs as jobsTable, UpstreamUnavailableError } from '@app/module';
import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { getWorkerDbName, pgConfig } from '../../setup/pg-config';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

// The execution loop reaches the backend config through its logger, which the shared setup stubs.
vi.mock('../../../../back/src/config', () => ({
  config: () => ({ postgres: { ...pgConfig, database: getWorkerDbName() } }),
  pmConfig: {},
  getProcessName: () => 'test',
}));

const services = createTestServices(db);
const system = () => services.withOrigin({ type: 'system' });

const KIND = 'upstream-outage-test-job';
const WORKER_ID = 'upstream-outage-test-worker';
const MINUTE_MS = 60_000;

const startIndexOf = (state: Record<string, unknown> | null): number => (typeof state?.startIndex === 'number' ? state.startIndex : 0);

describe('a run whose third-party API is unavailable', () => {
  let tenantId: string;

  beforeEach(async () => {
    await truncateAllTables(db);
    tenantId = (await createTenantWithAdmin(services)).tenantId;
  });

  const book = (maxAttempts: number) => system().jobs.enqueueJob({ kind: KIND, tenantId, payload: {}, maxAttempts });

  const rowOf = async (jobId: string) => {
    const [row] = await db
      .select({
        status: jobsTable.status,
        attempt: jobsTable.attempt,
        state: jobsTable.stateSnapshot,
        waitMs: sql<number>`extract(epoch from ${jobsTable.runAfter} - now()) * 1000`.mapWith(Number),
      })
      .from(jobsTable)
      .where(eq(jobsTable.id, jobId));
    return row;
  };

  const skipWait = (jobId: string) => db.update(jobsTable).set({ runAfter: new Date(0) }).where(eq(jobsTable.id, jobId));

  const runOnce = async (handler: JobHandler, options: JobRegistrationOptions = { restartAttemptsOnProgress: true }): Promise<void> => {
    const registry = new HandlerRegistry();
    registry.register(KIND, handler, options);
    const claimed = await system().jobs.claimNext(WORKER_ID, [KIND], 30_000, [KIND]);
    if (!claimed) {
      throw new Error('no run to claim');
    }
    await executeJob({
      job: claimed,
      workerId: WORKER_ID,
      jobsService: system().jobs,
      handlerRegistry: registry,
      engineSignal: new AbortController().signal,
      deferralPolicy: deferralPolicyFor(1_000),
    });
  };

  const unavailable: JobHandler = () => Promise.reject(new UpstreamUnavailableError('503'));
  const advanceThenFail: JobHandler = async (ctx) => {
    await ctx.saveStateSnapshot({ startIndex: startIndexOf(ctx.state) + 500 });
    throw new UpstreamUnavailableError('timed out');
  };

  it('should wait minutes in the queue, longer after each failure in a row', async () => {
    const { jobId } = await book(5);

    for (const minutes of [1, 5, 15, 30]) {
      await runOnce(unavailable);
      const row = await rowOf(jobId);
      expect(row.status).toBe('queued');
      // A few seconds of tolerance: the wait is read back after it was stamped.
      expect(row.waitMs).toBeGreaterThan(minutes * MINUTE_MS - 10_000);
      expect(row.waitMs).toBeLessThanOrEqual(minutes * MINUTE_MS * 1.1);
      await skipWait(jobId);
    }
  });

  it('should wait as long as the API asks for', async () => {
    const { jobId } = await book(5);

    await runOnce(() => Promise.reject(new UpstreamUnavailableError('429', { retryAfterMs: 20 * MINUTE_MS })));

    expect((await rowOf(jobId)).waitMs).toBeGreaterThan(20 * MINUTE_MS - 10_000);
  });

  it('should complete past more failures than it has attempts when it moves forward between them', async () => {
    const { jobId } = await book(5);
    for (let failure = 0; failure < 6; failure += 1) {
      await runOnce(advanceThenFail);
      await skipWait(jobId);
    }

    let resumedFrom: unknown;
    await runOnce((ctx) => {
      resumedFrom = ctx.state;
      return Promise.resolve();
    });

    expect(resumedFrom).toEqual({ startIndex: 3_000 });
    expect((await rowOf(jobId)).status).toBe('succeeded');
  });

  it('should end after its attempts when it saves the same position again and again', async () => {
    const { jobId } = await book(3);
    const standStill: JobHandler = async (ctx) => {
      await ctx.saveStateSnapshot({ startIndex: 500 });
      throw new UpstreamUnavailableError('503');
    };

    for (let failure = 0; failure < 3; failure += 1) {
      expect((await rowOf(jobId)).status).toBe('queued');
      await runOnce(standStill);
      await skipWait(jobId);
    }

    expect(await rowOf(jobId)).toMatchObject({ status: 'dlq', attempt: 3, state: { startIndex: 500 } });
  });

  it('should keep the restarted count through a release that hands the attempt back', async () => {
    const { jobId } = await book(5);
    await runOnce(unavailable);
    await skipWait(jobId);
    await system().jobs.claimNext(WORKER_ID, [KIND], 30_000, [KIND]);
    await system().jobs.saveStateSnapshot(jobId, WORKER_ID, { startIndex: 500 }, { restartAttempts: true });

    await system().jobs.releaseClaim(jobId, WORKER_ID);

    expect((await rowOf(jobId)).attempt).toBe(0);
  });

  it('should stay the one run of its key when a scheduled slot and a manual sync meet its wait', async () => {
    const { jobId } = await book(5);
    await runOnce(advanceThenFail);

    expect(await system().jobs.askActiveRuns(tenantId, KIND, { triggeredBy: 'scheduler' })).toBe(true);
    const manual = await system().jobs.enqueueJob({ kind: KIND, tenantId, payload: {}, triggeredBy: 'user', triggeredById: 'user-1', interactive: true });

    expect(manual).toEqual({ jobId, alreadyExisted: true });
    const active = await system().jobs.getActiveRunCounts(tenantId, [KIND]);
    expect(active).toEqual({ queued: 1, running: 0 });
  });

  it('should keep counting every failure, seconds apart, for a kind that asks for neither', async () => {
    const { jobId } = await book(2);
    const advanceThenBreak: JobHandler = async (ctx) => {
      await ctx.saveStateSnapshot({ startIndex: startIndexOf(ctx.state) + 500 });
      throw new Error('boom');
    };

    await runOnce(advanceThenBreak, {});
    const retried = await rowOf(jobId);
    expect(retried).toMatchObject({ status: 'queued', attempt: 1 });
    expect(retried.waitMs).toBeLessThan(10_000);

    await skipWait(jobId);
    await runOnce(advanceThenBreak, {});
    expect(await rowOf(jobId)).toMatchObject({ status: 'dlq', attempt: 2 });
  });
});
