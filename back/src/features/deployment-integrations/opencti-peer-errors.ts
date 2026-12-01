import { NonRetryableError } from '@app/module';
import { StructuredError } from '@app/utils';
import { TRPCError } from '@trpc/server';

// What OpenCTI answers for a refused token or a malformed request: another attempt answers the same.
const PERMANENT_TRPC_CODES: ReadonlySet<TRPCError['code']> = new Set(['UNAUTHORIZED', 'FORBIDDEN', 'BAD_REQUEST', 'NOT_FOUND']);

// The GraphQL answers of `opencti-managed-stream.ts` that refuse the call itself, whatever the attempt.
const PERMANENT_GRAPHQL_ANSWERS: ReadonlyArray<string> = [
  'OpenCTI GraphQL answered an error',
  'OpenCTI GraphQL answered an unexpected shape',
  'OpenCTI GraphQL answered no data',
  'OpenCTI did not answer the capabilities of the token user',
  'OpenCTI did not answer the id of the stream it created',
];

/**
 * Whether OpenCTI will answer the same on the next attempt: an authentication failure, any other 4xx
 * but a timeout or a rate limit, or a GraphQL answer refusing the call. A 5xx, a rate limit, a
 * connection refused or reset and a timeout are a peer still starting or overloaded, which a later
 * attempt may not meet; so is any other error, as the job runtime reads every error it is not told is
 * permanent. An error already non-retryable is left to the runtime as it is.
 */
export const isPermanentPeerError = (error: unknown): boolean => {
  if (error instanceof NonRetryableError) {
    return false;
  }
  if (error instanceof TRPCError) {
    return PERMANENT_TRPC_CODES.has(error.code);
  }
  if (error instanceof StructuredError) {
    const status = error.data.status;
    if (typeof status === 'number') {
      return status >= 400 && status < 500 && status !== 408 && status !== 429;
    }
    return PERMANENT_GRAPHQL_ANSWERS.includes(error.messageKey);
  }
  return false;
};

/** Rethrows a provisioning error, as non-retryable when OpenCTI will answer the same on the next attempt. */
export const rethrowPeerError = (error: unknown): never => {
  if (isPermanentPeerError(error)) {
    throw new NonRetryableError(error instanceof Error ? error.message : String(error), { cause: error });
  }
  throw error;
};
