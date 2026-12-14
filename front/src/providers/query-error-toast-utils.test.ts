import { TRPCClientError } from '@trpc/client';
import { describe, expect, it } from 'vitest';
import { shouldToastQueryError } from './query-error-toast-utils';

const refusal = (reason: string | null) => TRPCClientError.from({
  error: { message: 'You do not have access to this tenant', code: -32003, data: { code: 'FORBIDDEN', reason } },
});

describe('shouldToastQueryError', () => {
  it('should skip the toast for a tenant the reader no longer reaches', () => {
    expect(shouldToastQueryError(refusal('TENANT_ACCESS_DENIED'), undefined)).toBe(false);
  });

  it('should toast any other refusal', () => {
    expect(shouldToastQueryError(refusal(null), undefined)).toBe(true);
  });

  it('should toast an error that is not a tRPC one', () => {
    expect(shouldToastQueryError(new Error('Network down'), undefined)).toBe(true);
  });

  it('should skip the toast for a query that opted out', () => {
    expect(shouldToastQueryError(refusal(null), { skipErrorToast: true })).toBe(false);
  });
});
