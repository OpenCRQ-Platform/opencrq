import { TENANT_ACCESS_CHANGED_CHANNEL } from '@app/module';
import { createLogger } from '../../utils/logger';
import { startPgListenLoop } from '../../utils/pg-listen-loop';

const logger = createLogger({ feature: 'events' });

export interface TenantAccessListenerOptions {
  signal: AbortSignal,
  onAccessChanged: (userId: string) => void,
  // Fired after each LISTEN handshake; the caller re-checks live streams to recover any
  // tenant_access_changed NOTIFY dropped during the disconnect window.
  onListening?: () => void,
  reconnectDelayMs?: number,
}

// LISTEN tenant_access_changed → a user lost a membership or the super administrator flag, or a
// tenant was deleted under a super administrator, so their tenant streams re-check that they still
// reach the tenant. The payload is the bare user id.
export const startTenantAccessListener = (opts: TenantAccessListenerOptions): Promise<void> =>
  startPgListenLoop<string>({
    channel: TENANT_ACCESS_CHANGED_CHANNEL,
    signal: opts.signal,
    parse: (payload) => payload,
    onNotify: (userId) => opts.onAccessChanged(userId),
    onListening: opts.onListening,
    reconnectDelayMs: opts.reconnectDelayMs,
    logger,
  });
