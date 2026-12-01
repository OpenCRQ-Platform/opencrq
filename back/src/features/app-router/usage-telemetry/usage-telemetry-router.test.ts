import { describe, expect, it, vi } from 'vitest';

// The tRPC instance reaches the logger, which parses the process config at import time.
vi.mock('../../../utils/logger', () => ({
  createLogger: vi.fn().mockReturnValue({ logTrace: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logFromError: vi.fn() }),
}));

const { protectedProcedure, XTM_ONE_SESSION_ID } = await import('../../../trpc');
const { usageTelemetryRouter } = await import('./usage-telemetry-router');

const user = { id: 'user-1', email: 'admin@acme.com', name: 'Admin' };
const PAGE = '/platform/security';

const callerOf = (telemetry: Parameters<typeof usageTelemetryRouter>[1], context: { session: { id: string } | null }, readStatus?: Parameters<typeof usageTelemetryRouter>[2]) =>
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the router reads only the context fields set here
  usageTelemetryRouter(protectedProcedure, telemetry, readStatus).createCaller({ user, serviceAccount: null, ...context } as never);

describe('usageTelemetry.recordPageOpens', () => {
  it('should hand a signed-in user\'s pages to the counter', async () => {
    const onPagesOpened = vi.fn();

    await callerOf({ onPagesOpened }, { session: { id: 'session-1' } }).recordPageOpens({ pages: [{ page: PAGE, count: 2 }, { page: PAGE, count: 1 }] });

    expect(onPagesOpened).toHaveBeenCalledExactlyOnceWith([{ page: PAGE, count: 3 }]);
  });

  it('should refuse a call authenticated by an XTM One token, and count nothing', async () => {
    const onPagesOpened = vi.fn();

    await expect(callerOf({ onPagesOpened }, { session: { id: XTM_ONE_SESSION_ID } }).recordPageOpens({ pages: [{ page: PAGE, count: 1 }] }))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });

    expect(onPagesOpened).not.toHaveBeenCalled();
  });

  it('should refuse a service account, which has no session, and count nothing', async () => {
    const onPagesOpened = vi.fn();

    await expect(callerOf({ onPagesOpened }, { session: null }).recordPageOpens({ pages: [{ page: PAGE, count: 1 }] }))
      .rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    expect(onPagesOpened).not.toHaveBeenCalled();
  });
});

describe('usageTelemetry.getStatus', () => {
  it('should answer with what the injected reader reads', async () => {
    const status = { state: 'late' as const, lastSuccessAt: '2026-12-01T06:00:00.000Z' };

    expect(await callerOf({}, { session: { id: 'session-1' } }, () => Promise.resolve(status)).getStatus()).toEqual(status);
  });
});
