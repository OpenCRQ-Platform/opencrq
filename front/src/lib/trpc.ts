import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { createTRPCClient, httpBatchLink, httpBatchStreamLink, httpLink, httpSubscriptionLink, routerType, splitLink } from '@trpc/client';
import { createTRPCContext } from '@trpc/tanstack-react-query';
import { observable } from '@trpc/server/observable';
import { getRequestTenantId } from './tenant-accessor';
import { tenantBatchLink, tenantStampLink } from './tenant-batch-link';

export const { TRPCProvider, useTRPC, useTRPCClient } = createTRPCContext<TRPCRouter>();

let isLeaving = false;

/** Leaves the app for `href`: a call refused meanwhile no longer sends the page to the sign-in instead. */
export const leaveApp = (href: string): void => {
  isLeaving = true;
  window.location.replace(href);
};

const credentialedFetch: typeof fetch = (url, options) => fetch(url, { ...options, credentials: 'include' });

/** The browser lets a request marked `keepalive` finish after the page it left, which a reload or a closing tab cancels otherwise. */
const keepaliveFetch: typeof fetch = (url, options) => fetch(url, { ...options, credentials: 'include', keepalive: true });

const httpOptions = (tenantId: string | null) => ({
  url: '/trpc',
  headers: tenantId ? { 'x-tenant-id': tenantId } : {},
  fetch: credentialedFetch,
});

/**
 * A batch of queries is one GET carrying every input in its URL, which the reverse proxy refuses with
 * an HTML 414 past its limit (8 KB for nginx). A batch splits below it, and a single query past it
 * fails in the client, so the limit stays close to the proxy's.
 */
const batchOptions = (tenantId: string | null) => ({ ...httpOptions(tenantId), maxURLLength: 7000 });

export const trpcClient = createTRPCClient({
  router: routerType<TRPCRouter>(),
  links: [
    tenantStampLink(getRequestTenantId),
    () =>
      ({ next, op }) =>
        observable((observer) =>
          next(op).subscribe({
            next(value) {
              observer.next(value);
            },
            error(err) {
              // Back to the page once signed in again, which XTM One does with no click while its own session is open.
              if (err.data?.code === 'UNAUTHORIZED' && !isLeaving && window.location.pathname !== '/login') {
                const here = `${window.location.pathname}${window.location.search}${window.location.hash}`;
                window.location.href = `/login?${new URLSearchParams({ redirect: here }).toString()}`;
              }
              observer.error(err);
            },
            complete() {
              observer.complete();
            },
          }),
        ),
    splitLink({
      condition: (op) => op.type === 'subscription',
      true: httpSubscriptionLink({
        url: '/trpc',
        eventSourceOptions: () => ({ withCredentials: true }),
      }),
      false: splitLink({
        // A batch sends its calls in one body, which calls carrying hundreds of rows each would push
        // past the server's body limit: such a call asks for a request of its own.
        condition: (op) => op.context.skipBatch === true,
        true: tenantBatchLink((tenantId) => httpLink(httpOptions(tenantId))),
        false: splitLink({
          // Small calls sent as a page goes away: one that must outlive it asks for a request of its own, never batched with the others.
          condition: (op) => op.context.keepalive === true,
          true: tenantBatchLink((tenantId) => httpLink({ ...httpOptions(tenantId), fetch: keepaliveFetch })),
          false: splitLink({
            condition: (op) => op.type === 'query',
            // Mutations stay unstreamed: a streamed response sends its headers before the procedure
            // runs, and the auth mutations set or clear the session cookie from inside theirs.
            true: tenantBatchLink((tenantId) => httpBatchStreamLink(batchOptions(tenantId))),
            false: tenantBatchLink((tenantId) => httpBatchLink(batchOptions(tenantId))),
          }),
        }),
      }),
    }),
  ],
});
