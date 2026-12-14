import { describe, expect, it, vi } from 'vitest';
import { createDataChangedHub } from './data-changed-hub';
import { reconcileTenantAccess } from './tenant-access-reconcile';

vi.mock('../../utils/logger', () => ({
  createLogger: vi.fn().mockReturnValue({ logTrace: vi.fn(), logFromError: vi.fn() }),
}));

vi.mock('./tenant-access-listener', () => ({ startTenantAccessListener: vi.fn() }));

describe('reconcileTenantAccess', () => {
  it('asks nothing while no stream is watched', async () => {
    const hub = createDataChangedHub({ windowMs: 0, jobWindowMs: 0 });
    const listTenantReachingPairs = vi.fn().mockResolvedValue([]);

    await reconcileTenantAccess(hub, listTenantReachingPairs);

    expect(listTenantReachingPairs).not.toHaveBeenCalled();
  });

  it('asks once for every watched pair and rechecks only the users with a pair that lost its tenant', async () => {
    const hub = createDataChangedHub({ windowMs: 0, jobWindowMs: 0 });
    const rechecked: Array<string> = [];
    hub.watchUserAccess('user-1', 'tenant-a', () => rechecked.push('user-1 on tenant-a'));
    hub.watchUserAccess('user-1', 'tenant-b', () => rechecked.push('user-1 on tenant-b'));
    hub.watchUserAccess('user-2', 'tenant-a', () => rechecked.push('user-2 on tenant-a'));
    const listTenantReachingPairs = vi.fn().mockResolvedValue([
      { userId: 'user-1', tenantId: 'tenant-a' },
      { userId: 'user-2', tenantId: 'tenant-a' },
    ]);

    await reconcileTenantAccess(hub, listTenantReachingPairs);

    expect(listTenantReachingPairs).toHaveBeenCalledExactlyOnceWith([
      { userId: 'user-1', tenantId: 'tenant-a' },
      { userId: 'user-1', tenantId: 'tenant-b' },
      { userId: 'user-2', tenantId: 'tenant-a' },
    ]);
    expect(rechecked).toEqual(['user-1 on tenant-a', 'user-1 on tenant-b']);
    hub.closeAll();
  });
});
