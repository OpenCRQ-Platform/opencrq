import { beforeEach, describe, expect, it, vi } from 'vitest';

// The tRPC instance reaches the logger, which parses the process config at import time.
vi.mock('../../../utils/logger', () => ({
  createLogger: vi.fn().mockReturnValue({ logTrace: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logFromError: vi.fn() }),
}));
vi.mock('../../finding-score/finding-score-recompute-queue', () => ({ requestFindingScoreRecompute: vi.fn() }));

const { trpcInstance } = await import('../../../trpc');
const { supportingAssetsRouter } = await import('./supporting-assets-router');

const tenantId = '0198a2b4-7c3d-7e5f-8a9b-0c1d2e3f4a5c';
const upsertPushedAssets = vi.fn();
const procedure = trpcInstance.procedure.use(({ next }) => next({
  ctx: { services: { withOrigin: () => ({ supportingAssets: { upsertPushedAssets } }) }, origin: { type: 'client', userId: 'user-1', tenantId } },
}));
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the router reads only the context fields set above
const caller = supportingAssetsRouter(procedure as never, procedure as never).createCaller({} as never);

const push = (dates: Record<string, unknown>) => caller.upsertPushedAssets({
  origin: 'xtm_one',
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the wire carries any JSON, and the refusals below are about the values the type leaves out
  assets: [{ sourceAssetId: 'xtm-1', categoryId: 'host', ...dates } as never],
});

beforeEach(() => {
  upsertPushedAssets.mockReset().mockResolvedValue({ items: [], folds: [], refusedFolds: [], failedFolds: [] });
});

describe('supportingAssets.upsertPushedAssets sighting dates', () => {
  it('should hand the service the instants an ISO 8601 date names, whatever its time zone', async () => {
    await push({ firstSeenAt: '2026-11-02T10:00:00.123456+02:00', lastSeenAt: '2026-12-30T22:15:00Z' });

    expect(upsertPushedAssets).toHaveBeenCalledWith([expect.objectContaining({
      firstSeenAt: new Date('2026-11-02T08:00:00.123Z'),
      lastSeenAt: new Date('2026-12-30T22:15:00Z'),
    })]);
  });

  it('should accept a push whose dates are null or absent', async () => {
    await push({ firstSeenAt: null, lastSeenAt: null });
    await push({});

    expect(upsertPushedAssets).toHaveBeenNthCalledWith(1, [{ sourceAssetId: 'xtm-1', categoryId: 'host', firstSeenAt: null, lastSeenAt: null }]);
    expect(upsertPushedAssets).toHaveBeenNthCalledWith(2, [{ sourceAssetId: 'xtm-1', categoryId: 'host' }]);
  });

  it.each(['yesterday', '', '1', '2026-02-31T10:00:00Z', '2026-12-30T22:15:00', 0, true])('should refuse %j by name, and write nothing', async (unreadable) => {
    await expect(push({ lastSeenAt: unreadable })).rejects.toThrow(/lastSeenAt[\s\S]*Expected an ISO 8601 date|Expected an ISO 8601 date[\s\S]*lastSeenAt/);
    expect(upsertPushedAssets).not.toHaveBeenCalled();
  });
});
