import { msg } from '@lingui/core/macro';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { i18n, trpcClient, useToast } from '../../lib';
import { reloadToastAction } from '../../providers/reload-toast-action';
import { BUNDLE_VERSION, raisesNewVersionNotice } from './health-check-utils';

const observer = new QueryObserver(new QueryClient(), {
  queryKey: [['health']],
  queryFn: () => trpcClient.health.query(),
  refetchInterval: 5_000,
  retry: 0,
});

export const HealthCheck = () => {
  const failedQueries = useRef(3);
  const toastIds = useRef<Array<string>>([]);
  const { toast, toasts } = useToast();
  const disconnectedToast = useRef<ReturnType<typeof toast>>(null);
  const newVersionNotice = useRef<{ version: string, toast: ReturnType<typeof toast> } | null>(null);
  const closedVersion = useRef<string | null>(null);

  useEffect(() => {
    toastIds.current = toasts.filter((t) => t.open).map((t) => t.id);
    // A toast another one pushed off leaves the list; one the reader closed stays in it, closed.
    const notice = newVersionNotice.current;
    if (notice && toasts.some((t) => t.id === notice.toast.id && !t.open)) {
      closedVersion.current = notice.version;
      newVersionNotice.current = null;
    }
  }, [toasts]);

  useEffect(() => {
    const showNewVersionNotice = (serverVersion: string) => {
      const notice = newVersionNotice.current;
      if (notice && notice.version !== serverVersion) {
        newVersionNotice.current = null;
        notice.toast.dismiss();
      }
      const raises = raisesNewVersionNotice(BUNDLE_VERSION, serverVersion, {
        noticeVersion: newVersionNotice.current?.version ?? null,
        noticeOpen: toastIds.current.includes(newVersionNotice.current?.toast.id ?? ''),
        closedVersion: closedVersion.current,
        otherToastOpen: toastIds.current.some((id) => id !== newVersionNotice.current?.toast.id),
      });
      if (raises) {
        newVersionNotice.current = {
          version: serverVersion,
          toast: toast({
            description: i18n._(msg`A new version is available. This tab still runs the previous version. Reload it to use the new one.`),
            duration: Infinity,
            ...reloadToastAction(),
          }),
        };
      }
    };

    const unsubscribe = observer.subscribe((result) => {
      if (result.status === 'error' || result.data?.status === 'error') {
        failedQueries.current += 1;
        if (!toastIds.current.includes(disconnectedToast.current?.id ?? '') && failedQueries.current >= 3) {
          disconnectedToast.current = toast({
            variant: 'destructive',
            description: result.data?.status === 'error' ? i18n._(msg`The server has internal issues.`) : i18n._(msg`The server is not responding.`),
            duration: Infinity,
          });
        }
      } else if (result.status === 'success') {
        failedQueries.current = 0;
        disconnectedToast.current?.dismiss();
        disconnectedToast.current = null;
        showNewVersionNotice(result.data.version);
      }
    });
    return () => {
      unsubscribe();
    };
  }, [toast]);

  return null;
};
