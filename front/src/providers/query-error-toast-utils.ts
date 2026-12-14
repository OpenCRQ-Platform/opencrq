import { TRPCClientError } from '@trpc/client';

/**
 * The `data.reason` of a refusal whose query fails silently. `TENANT_ACCESS_DENIED` fails every
 * query of a tenant the reader was just removed from, at once, while the tenant route already sends
 * them where they land.
 */
const SILENT_REASONS: ReadonlySet<unknown> = new Set(['TENANT_ACCESS_DENIED']);

/** Whether a failed query raises the global error toast. */
export const shouldToastQueryError = (error: Error, meta: { skipErrorToast?: boolean } | undefined): boolean => {
  if (meta?.skipErrorToast) {
    return false;
  }
  return !(error instanceof TRPCClientError && SILENT_REASONS.has(error.data?.reason));
};
