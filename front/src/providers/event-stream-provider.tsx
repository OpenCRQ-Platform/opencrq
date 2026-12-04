import type { FunctionComponent, ReactNode } from 'react';
import { msg } from '@lingui/core/macro';
import { skipToken, useQueryClient } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useSubscription } from '@trpc/tanstack-react-query';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { i18n, useToast, useTRPC } from '../lib';
import { useAuth } from './auth-context';
import { createDoorbellGate, planDoorbellInvalidations } from './event-stream-utils';
import { reloadToastAction } from './reload-toast-action';

// How long the stream may stay degraded before we warn the user. Kept short relative to the
// server inactivity window so a genuine outage surfaces quickly, while brief blips and silent
// socket re-creations (which resolve well within this window) stay banner-free.
const DESYNC_GRACE_MS = 5_000;
// Backoff bounds for re-subscribing after the SSE stream dies terminally (the backend restarted and
// a proxy answered the reconnect with an HTTP error, which EventSource treats as fatal) or the server
// ended it on shutdown.
const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 15_000;

const DoorbellHoldContext = createContext<() => () => void>(() => () => {});

/**
 * Holds the page's refreshes until 300 ms after the returned release is called, then refreshes once
 * for every doorbell rung meanwhile. Release it however the work ends: until then, or for up to 15 s, the page refreshes nothing.
 */
export const useHoldDoorbells = () => useContext(DoorbellHoldContext);

export const EventStreamProvider: FunctionComponent<{ children: ReactNode }> = ({ children }) => {
  const trpc = useTRPC();
  const auth = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isAuthenticated = auth.status === 'logged-in';

  const { tenantId } = useParams({ strict: false });

  const [doorbells] = useState(() => createDoorbellGate((doorbell) => {
    for (const invalidation of planDoorbellInvalidations(doorbell, document.visibilityState === 'hidden')) {
      // eslint-disable-next-line no-restricted-syntax -- this is the SSE doorbell mechanism itself; it is what every other invalidation in the app defers to.
      void queryClient.invalidateQueries(invalidation);
    }
  }));

  const reconnectAttempt = useRef(0);

  const { status, reset } = useSubscription(trpc.events.onDataChanged.subscriptionOptions(
    isAuthenticated ? { tenantId: tenantId ?? null } : skipToken,
    { onData: (doorbell) => doorbells.ring(doorbell) },
  ));
  // A subscribed stream is `idle` only once the server ended it, whereas a stream never subscribed,
  // logged out, is `idle` from the start.
  const isDown = status === 'error' || (status === 'idle' && isAuthenticated);
  // tRPC's subscription recovers neither from a terminal `error` nor from an end, so re-subscribe
  // after a capped backoff, whatever the error: an `UNAUTHORIZED` answer already sends the page to
  // the sign-in, and a session that ended otherwise turns the subscription off once `isLoggedIn`
  // says so. A `FORBIDDEN`, a tenant the reader was removed from, retries until the page leaves that
  // tenant, which the banner's Reload does, the tenant route sending the reader where they land.
  useEffect(() => {
    if (status === 'pending') {
      reconnectAttempt.current = 0;
      return;
    }
    if (!isDown) {
      return;
    }
    const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_MIN_MS * 2 ** reconnectAttempt.current);
    const timer = setTimeout(() => {
      reconnectAttempt.current += 1;
      reset();
    }, delay);
    return () => clearTimeout(timer);
  }, [status, isDown, reset]);

  // Desync banner. Collapse the four-state status into healthy vs degraded so the grace timer
  // keeps ticking while the stream flaps between `connecting` and `error` during reconnect —
  // keying the effect on the raw status would reset the clock on every flap and never fire.
  const desyncToast = useRef<ReturnType<typeof toast> | null>(null);
  const graceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isDegraded = useRef(false);
  // Whether we have already had a live connection. Lets us tell the first connect (queries fetch
  // on their own) from a re-connect (doorbells were missed while the stream was down — resync).
  const everConnected = useRef(false);

  const phase = status === 'pending' ? 'connected' : isAuthenticated ? 'degraded' : 'idle';

  useEffect(() => {
    const clearGrace = () => {
      if (graceTimer.current !== null) {
        clearTimeout(graceTimer.current);
        graceTimer.current = null;
      }
    };
    const dismissBanner = () => {
      desyncToast.current?.dismiss();
      desyncToast.current = null;
    };

    if (phase === 'connected') {
      clearGrace();
      if (isDegraded.current) {
        isDegraded.current = false;
        dismissBanner();
      }
      if (everConnected.current) {
        // Re-connect: catch up on doorbells missed while the stream was down, including the
        // silent-death case where the socket stayed open with no banner.
        for (const invalidation of planDoorbellInvalidations({ procedures: [], all: true }, document.visibilityState === 'hidden')) {
          // eslint-disable-next-line no-restricted-syntax -- this is the SSE doorbell mechanism's own reconnect resync; it is what every other invalidation in the app defers to.
          void queryClient.invalidateQueries(invalidation);
        }
      }
      everConnected.current = true;
      return;
    }

    if (phase === 'idle') {
      clearGrace();
      isDegraded.current = false;
      everConnected.current = false;
      dismissBanner();
      return;
    }

    // `degraded` (reconnecting or errored): arm the banner once the grace window elapses. No
    // cleanup that clears the timer here — `connecting` and `error` collapse to the same phase,
    // so this effect does not re-run between them and the grace clock survives the reconnect loop.
    if (isDegraded.current || graceTimer.current !== null) {
      return;
    }
    graceTimer.current = setTimeout(() => {
      graceTimer.current = null;
      isDegraded.current = true;
      desyncToast.current = toast({
        variant: 'destructive',
        description: i18n._(msg`Live updates are interrupted — displayed data may be out of date.`),
        duration: Infinity,
        ...reloadToastAction(),
      });
    }, DESYNC_GRACE_MS);
  }, [phase, toast, queryClient]);

  // Drop a lingering banner and any pending grace timer if the provider itself unmounts.
  useEffect(() => () => {
    desyncToast.current?.dismiss();
    if (graceTimer.current !== null) {
      clearTimeout(graceTimer.current);
    }
  }, []);

  return <DoorbellHoldContext value={doorbells.hold}>{children}</DoorbellHoldContext>;
};
