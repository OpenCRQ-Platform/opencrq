import type { DataChangedHub, WatchedTenantAccess } from './data-changed-hub';
import { createLogger } from '../../utils/logger';
import { startTenantAccessListener } from './tenant-access-listener';

const { logFromError } = createLogger({ feature: 'events' });

/** Answers, in one read, which of the pairs given still reach their tenant. */
export type ListTenantReachingPairs = (pairs: ReadonlyArray<WatchedTenantAccess>) => Promise<ReadonlyArray<WatchedTenantAccess>>;

const pairKey = ({ userId, tenantId }: WatchedTenantAccess): string => `${userId}:${tenantId}`;

/**
 * Rings the recheck of every user with a live stream on a tenant they no longer reach, for a
 * tenant_access_changed NOTIFY dropped while the LISTEN was reconnecting. One read whatever the number
 * of open streams; each user it names then rechecks their streams one by one.
 */
export const reconcileTenantAccess = async (hub: DataChangedHub, listTenantReachingPairs: ListTenantReachingPairs): Promise<void> => {
  const watched = hub.watchedTenantAccess();
  if (watched.length === 0) {
    return;
  }
  const reaching = new Set((await listTenantReachingPairs(watched)).map(pairKey));
  const lostAccess = new Set(watched.filter((pair) => !reaching.has(pairKey(pair))).map((pair) => pair.userId));
  lostAccess.forEach((userId) => hub.notifyUserAccessChanged(userId));
};

export interface TenantAccessWatchOptions {
  signal: AbortSignal,
  hub: DataChangedHub,
  listTenantReachingPairs: ListTenantReachingPairs,
  reconnectDelayMs?: number,
}

/** Rechecks the streams of a user the tenant_access_changed LISTEN names, and reconciles every live stream on each (re)connect. */
export const watchTenantAccess = ({ signal, hub, listTenantReachingPairs, reconnectDelayMs }: TenantAccessWatchOptions): Promise<void> =>
  startTenantAccessListener({
    signal,
    onAccessChanged: (userId) => hub.notifyUserAccessChanged(userId),
    onListening: () => {
      reconcileTenantAccess(hub, listTenantReachingPairs).catch((err) => logFromError(err, 'tenant access reconcile after reconnect failed'));
    },
    reconnectDelayMs,
  });
