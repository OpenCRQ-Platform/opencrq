import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useTRPC } from '../../../lib';
import { createPageCounter, pageOfMatches, withoutTrailingSlash } from '../page-counter-utils';
import { USAGE_STATUS_REFRESH_MS } from '../usage-status-refresh';

const SEND_EVERY_MS = 60_000;
const STATUS_STALE_MS = 5 * USAGE_STATUS_REFRESH_MS;

/**
 * Counts the pages opened in the browser and sends them in batches, on a timer and when the page is
 * hidden, so opening a page costs no request of its own. Only page identifiers leave, never a URL.
 * Nothing is sent while the operator has turned the telemetry off, and what was held is dropped.
 */
export const usePageTracking = (): void => {
  const router = useRouter();
  const trpc = useTRPC();
  const [counter] = useState(createPageCounter);
  // Outside the effect, which StrictMode runs twice: the page on screen must not be counted by each run.
  const lastPathname = useRef<string>(undefined);
  const queryClient = useQueryClient();
  // Unknown until the status is read: pages are held meanwhile, and dropped when the answer is off.
  const [enabled, setEnabled] = useState<boolean>();
  const { mutate: recordPageOpens } = useMutation(trpc.usageTelemetry.recordPageOpens.mutationOptions({
    meta: { skipSuccessToast: true, skipErrorToast: true },
    // The batch sent as the page goes away must outlive it: a reload cancels any other request.
    trpc: { context: { keepalive: true } },
  }));

  // Asked on a timer and never observed: a mounted query would be refetched by the doorbell on every
  // data change. The answer stays fresh for several ticks, so a read costs a request every few minutes
  // and only a failed one is retried at each tick.
  useEffect(() => {
    let cancelled = false;
    const read = () => {
      queryClient.query(trpc.usageTelemetry.getStatus.queryOptions(undefined, {
        staleTime: STATUS_STALE_MS,
        retry: false,
        meta: { skipErrorToast: true },
      })).then(
        (status) => {
          if (!cancelled) {
            setEnabled(status.state !== 'disabled');
          }
        },
        () => undefined,
      );
    };
    read();
    const timer = setInterval(read, USAGE_STATUS_REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [queryClient, trpc]);

  useEffect(() => {
    if (enabled === false) {
      counter.clear();
      return undefined;
    }
    const open = () => {
      const pathname = withoutTrailingSlash(router.state.location.pathname);
      if (pathname === lastPathname.current) {
        return;
      }
      lastPathname.current = pathname;
      const page = pageOfMatches(router.state.matches);
      if (page !== undefined) {
        counter.add(page);
      }
    };
    open();
    return router.subscribe('onResolved', open);
  }, [counter, enabled, router]);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const flush = () => {
      const pages = counter.take();
      if (pages.length > 0) {
        recordPageOpens({ pages });
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flush();
      }
    };
    const timer = setInterval(flush, SEND_EVERY_MS);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [counter, enabled, recordPageOpens]);
};
