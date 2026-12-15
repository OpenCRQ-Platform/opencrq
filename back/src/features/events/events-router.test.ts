import type * as appModule from '@app/module';
import { uuidv7 } from 'uuidv7';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { protectedProcedure } from '../../trpc';
import { createDataChangedHub } from './data-changed-hub';
import { eventsRouter } from './events-router';

const { callerReachesTenant, logFromError } = vi.hoisted(() => ({
  callerReachesTenant: vi.fn<(tenantId: string) => Promise<boolean>>(),
  logFromError: vi.fn(),
}));

// The tRPC middlewares reach the logger, which parses the process config at import time.
vi.mock('../../utils/logger', () => ({
  createLogger: vi.fn().mockReturnValue({ logTrace: vi.fn(), logFromError }),
}));

vi.mock('@app/module', async (importOriginal) => ({
  ...await importOriginal<typeof appModule>(),
  createServices: () => ({ withOrigin: () => ({ tenants: { callerReachesTenant } }) }),
}));

const settle = (ms: number): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

describe('events.onDataChanged tenant access', () => {
  const hub = createDataChangedHub({ windowMs: 0, jobWindowMs: 0 });
  let shutdown: AbortController;

  const streamOf = async (userId: string, tenantId: string) => {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the services are mocked, so the database is never reached
    const caller = eventsRouter({ protectedProcedure }, {} as never, hub, shutdown.signal, () => ({ procedures: [], all: true }))
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- only the fields the auth middleware reads are needed here
      .createCaller({ user: { id: userId }, session: { id: uuidv7(), expiresAt: new Date(Date.now() + 3_600_000) } } as never);
    return (await caller.events.onDataChanged({ tenantId }))[Symbol.asyncIterator]();
  };

  const endsWithin = async (stream: AsyncIterator<unknown>): Promise<boolean> => {
    const outcome = await Promise.race([
      stream.next().then((result) => result.done === true, () => true),
      settle(1_000).then(() => false),
    ]);
    return outcome;
  };

  beforeEach(() => {
    shutdown = new AbortController();
  });

  afterEach(() => {
    shutdown.abort();
    hub.closeAll();
    callerReachesTenant.mockReset();
    logFromError.mockReset();
  });

  it('should end a stream whose access is revoked while its connect check is answering', async () => {
    const userId = uuidv7();
    callerReachesTenant
      .mockImplementationOnce(() => {
        hub.notifyUserAccessChanged(userId);
        return Promise.resolve(true);
      })
      .mockResolvedValue(false);

    const ended = await endsWithin(await streamOf(userId, uuidv7()));

    expect(ended).toBe(true);
  });

  it('should log a failed recheck and end the stream', async () => {
    const userId = uuidv7();
    const tenantId = uuidv7();
    const failure = new Error('connection lost');
    callerReachesTenant
      .mockImplementationOnce(() => {
        hub.notifyUserAccessChanged(userId);
        return Promise.resolve(true);
      })
      .mockRejectedValue(failure);

    const ended = await endsWithin(await streamOf(userId, tenantId));

    expect(ended).toBe(true);
    expect(logFromError).toHaveBeenCalledWith(failure, expect.any(String), { userId, tenantId });
  });
  it('should drop its access watcher and its connection slot once the stream ends', async () => {
    const userId = uuidv7();
    callerReachesTenant.mockResolvedValueOnce(true).mockResolvedValue(false);
    const stream = await streamOf(userId, uuidv7());
    const ending = endsWithin(stream);
    await vi.waitFor(() => {
      expect(hub.watchedTenantAccess()).toHaveLength(1);
      expect(callerReachesTenant).toHaveBeenCalledTimes(1);
    });

    hub.notifyUserAccessChanged(userId);

    expect(await ending).toBe(true);
    expect(hub.watchedTenantAccess()).toEqual([]);
    expect(hub.reserve(userId, 1)).toBe(true);
  });

  it('should drop the access watcher of a stream the server shuts down', async () => {
    const userId = uuidv7();
    callerReachesTenant.mockResolvedValue(true);
    const stream = await streamOf(userId, uuidv7());
    const ending = endsWithin(stream);
    await vi.waitFor(() => {
      expect(hub.watchedTenantAccess()).toHaveLength(1);
      expect(callerReachesTenant).toHaveBeenCalledTimes(1);
    });

    shutdown.abort();

    expect(await ending).toBe(true);
    expect(hub.watchedTenantAccess()).toEqual([]);
    expect(hub.reserve(userId, 1)).toBe(true);
  });

  it('should refuse a tenant the user does not reach before counting the connection', async () => {
    const userId = uuidv7();
    callerReachesTenant.mockResolvedValue(false);
    for (let slot = 0; slot < 100; slot += 1) {
      hub.reserve(userId, 100);
    }

    const stream = await streamOf(userId, uuidv7());

    await expect(stream.next()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(hub.watchedTenantAccess()).toEqual([]);
  });
});
