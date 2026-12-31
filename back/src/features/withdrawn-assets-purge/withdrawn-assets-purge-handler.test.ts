import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobContext } from '@app/module';

const mockPurge = vi.fn();
const mockWithOrigin = vi.fn().mockReturnValue({ supportingAssets: { purgeWithdrawnPushLeftovers: mockPurge } });
const mockLogTrace = vi.fn();

vi.mock('@app/module', () => ({
  allServiceDefinitions: [],
  createServices: vi.fn().mockReturnValue({ withOrigin: mockWithOrigin }),
}));

vi.mock('../../engines/db', () => ({ dbEngine: { db: {} } }));

vi.mock('../../utils/logger', () => ({
  createLogger: vi.fn().mockReturnValue({ logTrace: mockLogTrace }),
}));

const { withdrawnAssetsPurgeHandler } = await import('./withdrawn-assets-purge-handler');

const ctx: JobContext = {
  jobId: 'job-1',
  tenantId: 'tenant-abc',
  kind: 'withdrawn-assets-purge',
  interactive: false,
  payload: {},
  attempt: 1,
  state: null,
  signal: new AbortController().signal,
  updateProgress: vi.fn().mockResolvedValue(undefined),
  saveStateSnapshot: vi.fn().mockResolvedValue(undefined),
};

describe('withdrawnAssetsPurgeHandler', () => {
  beforeEach(() => {
    mockPurge.mockReset().mockResolvedValue(3);
    mockLogTrace.mockClear();
  });

  it('purges under the job of its tenant and logs how many assets went', async () => {
    await withdrawnAssetsPurgeHandler(ctx);

    expect(mockWithOrigin).toHaveBeenCalledWith({ type: 'job', tenantId: 'tenant-abc', jobKind: 'withdrawn-assets-purge', interactive: false });
    expect(mockPurge).toHaveBeenCalledExactlyOnceWith(ctx.signal);
    expect(mockLogTrace).toHaveBeenCalledExactlyOnceWith(expect.any(String), { tenantId: 'tenant-abc', assetsPurged: 3 });
  });
});
