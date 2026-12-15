import { createServices, tenantsService } from '@app/module';
import type { DrizzleDB } from '@app/module';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import type { ProtectedProcedure } from '../../trpc';
import type { DataChangedHub } from './data-changed-hub';
import type { DoorbellResolver } from './doorbell-resolver';
import { router, sessionExpirySignal } from '../../trpc';
import { createLogger } from '../../utils/logger';

const { logFromError } = createLogger({ feature: 'events' });

// Per-user cap on concurrent event streams - a product policy; the hub only counts - avoid ddos.
const MAX_CONNECTIONS_PER_USER = 100;

/**
 * Exposes a single SSE subscription, `events.onDataChanged`, that acts as a cache-invalidation
 * doorbell: it yields whenever data the user can see changes, naming the query procedures the
 * change made stale so the client refetches those and nothing else, or `all` when the change
 * cannot be named (a LISTEN reconnect).
 */
export const eventsRouter = (
  { protectedProcedure }: { protectedProcedure: ProtectedProcedure },
  db: DrizzleDB,
  hub: DataChangedHub,
  shutdownSignal: AbortSignal,
  resolveDoorbell: DoorbellResolver,
) => {
  const services = createServices([tenantsService], db);

  return router({
    events: router({
      onDataChanged: protectedProcedure
        .input(z.object({ tenantId: z.uuid().nullable() }))
        .subscription(async function* onDataChanged({ ctx, input, signal }) {
          const userId = ctx.user.id;
          const { tenantId } = input;

          // The stream's tenant is its input, not the request's header, so the tenants policy is asked
          // for that tenant from the user's tenant-less origin.
          const reachesTenant = (streamTenantId: string) =>
            services.withOrigin({ type: 'platform', userId }).tenants.callerReachesTenant(streamTenantId);

          // A stream bound to a tenant also ends once its user stops reaching it: the
          // tenant_access_changed LISTEN names the user and the stream asks the tenants policy again,
          // and `reconcileTenantAccess` rings the same recheck for a NOTIFY dropped during a LISTEN
          // reconnect.
          const accessLost = new AbortController();
          const unwatchAccess = tenantId
            ? hub.watchUserAccess(userId, tenantId, () => {
              if (accessLost.signal.aborted) {
                return;
              }
              reachesTenant(tenantId)
                .then((reaches) => {
                  if (!reaches) {
                    accessLost.abort();
                  }
                })
                // A failed check must not leave the stream open on a tenant it may have lost.
                .catch((err: unknown) => {
                  logFromError(err, 'Tenant access recheck failed: the event stream ends', { userId, tenantId });
                  accessLost.abort();
                });
            })
            : () => {};

          try {
            // Asked only once the access watcher is registered: a revocation committed while this
            // check runs would otherwise ring no watcher and leave the stream open on its stale answer.
            if (tenantId && !(await reachesTenant(tenantId))) {
              throw new TRPCError({ code: 'FORBIDDEN', message: 'Not a member of this tenant' });
            }

            if (!hub.reserve(userId, MAX_CONNECTIONS_PER_USER)) {
              throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: 'Too many event-stream connections' });
            }

            // The stream authenticates once at connect, so bind its lifetime to the session two ways:
            // a single timer that fires at the session's fixed expiry (the backstop: it alone catches
            // plain expiry), and an immediate push when this session is invalidated (logout) via the
            // hub's session_revoked LISTEN. A NOTIFY dropped during a LISTEN reconnect is recovered by
            // the reconcile sweep wired in the events feature's onListening.
            const sessionRevoked = new AbortController();
            const { signal: expired, dispose: stopExpiryTimer } = sessionExpirySignal(ctx.session.expiresAt);
            const unwatch = hub.watchSession(ctx.session.id, () => sessionRevoked.abort());

            try {
              // A tenant-scoped stream still receives global doorbells; an empty set receives only those.
              const tenantIds = tenantId ? [tenantId] : [];

              // Ends when the client disconnects, the server shuts down, the user stops reaching the
              // tenant, or the session is revoked, whichever comes first.
              const lifetime = AbortSignal.any(
                [signal, shutdownSignal, expired, sessionRevoked.signal, accessLost.signal].filter((s): s is AbortSignal => s !== undefined),
              );
              for await (const event of hub.subscribe({ tenantIds, signal: lifetime })) {
                // Built rather than forwarded: the subscription declares no output schema, so
                // anything left on the event would reach the client.
                const { procedures, all } = resolveDoorbell(event);
                yield { tenantId: event.tenantId, procedures, all };
              }
            } finally {
              stopExpiryTimer();
              unwatch();
              hub.release(userId);
            }
          } finally {
            unwatchAccess();
          }
        }),
    }),
  });
};

export type EventsRouter = ReturnType<typeof eventsRouter>;
