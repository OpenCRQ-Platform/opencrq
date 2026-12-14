import type * as appModule from '@app/module';
import { uuidv7 } from 'uuidv7';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { protectedProcedure } from '../../trpc';
import { createDataChangedHub } from './data-changed-hub';
import { eventsRouter } from './events-router';

const { callerReachesTenant } = vi.hoisted(() => ({ callerReachesTenant: vi.fn<(tenantId: string) => Promise<boolean>>() }));

// The tRPC middlewares reach the logger, which parses the process config at import time.
vi.mock('../../utils/logger', () => ({
  createLogger: vi.fn().mockReturnValue({ logTrace: vi.fn(), logFromError: vi.fn() }),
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
  const shutdown = new AbortController();

  afterEach(() => {
    shutdown.abort();
    hub.closeAll();
    callerReachesTenant.mockReset();
  });

  it('should end a stream whose access is revoked while its connect check is answering', async () => {
    const userId = uuidv7();
    callerReachesTenant
      .mockImplementationOnce(() => {
        hub.notifyUserAccessChanged(userId);
        return Promise.resolve(true);
      })
      .mockResolvedValue(false);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the services are mocked, so the database is never reached
    const caller = eventsRouter({ protectedProcedure }, {} as never, hub, shutdown.signal, () => ({ procedures: [], all: true }))
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- only the fields the auth middleware reads are needed here
      .createCaller({ user: { id: userId }, session: { id: uuidv7(), expiresAt: new Date(Date.now() + 3_600_000) } } as never);
    const stream = (await caller.events.onDataChanged({ tenantId: uuidv7() }))[Symbol.asyncIterator]();

    const ended = await Promise.race([
      stream.next().then((result) => result.done === true, () => true),
      settle(1_000).then(() => false),
    ]);

    expect(ended).toBe(true);
  });
});
