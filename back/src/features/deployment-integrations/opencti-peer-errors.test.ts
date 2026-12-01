import { isErrorRetryable, NonRetryableError } from '@app/module';
import { newError } from '@app/utils';
import { TRPCError } from '@trpc/server';
import { describe, expect, it, vi } from 'vitest';
import { DEPLOYMENT_STREAM_MAX_ATTEMPTS } from './deployment-integrations';
import { isPermanentPeerError, rethrowPeerError } from './opencti-peer-errors';

const http = (status: number) => newError('OpenCTI GraphQL call failed', { status, body: 'Service Temporarily Unavailable' });

describe('isPermanentPeerError', () => {
  it('leaves a peer still starting retryable: 5xx, rate limit, timeout, refused connection', () => {
    expect(isPermanentPeerError(new TRPCError({ code: 'BAD_GATEWAY', message: 'OpenCTI GraphQL error: 502 Service Temporarily Unavailable' }))).toBe(false);
    expect(isPermanentPeerError(new TRPCError({ code: 'TOO_MANY_REQUESTS', message: 'rate-limited' }))).toBe(false);
    expect(isPermanentPeerError(http(502))).toBe(false);
    expect(isPermanentPeerError(http(503))).toBe(false);
    expect(isPermanentPeerError(http(408))).toBe(false);
    expect(isPermanentPeerError(http(429))).toBe(false);
    expect(isPermanentPeerError(new TypeError('fetch failed', { cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) }))).toBe(false);
    expect(isPermanentPeerError(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))).toBe(false);
  });

  it('reads an authentication failure, another 4xx or a refused GraphQL call as permanent', () => {
    expect(isPermanentPeerError(new TRPCError({ code: 'UNAUTHORIZED', message: 'OpenCTI GraphQL auth error (401)' }))).toBe(true);
    expect(isPermanentPeerError(new TRPCError({ code: 'BAD_REQUEST', message: 'OpenCTI GraphQL error: 404' }))).toBe(true);
    expect(isPermanentPeerError(http(401))).toBe(true);
    expect(isPermanentPeerError(http(403))).toBe(true);
    expect(isPermanentPeerError(newError('OpenCTI GraphQL answered an error', { errors: '[]' }))).toBe(true);
  });

  it('leaves an error already non-retryable to the runtime as it is', () => {
    const error = new NonRetryableError('no connection');
    expect(isPermanentPeerError(error)).toBe(false);
    expect(() => rethrowPeerError(error)).toThrow(error);
  });

  it('rethrows a permanent error as non-retryable and a transient one as it is', () => {
    expect(() => rethrowPeerError(http(401))).toThrow(NonRetryableError);
    const transient = http(502);
    expect(() => rethrowPeerError(transient)).toThrow(transient);
  });
});

describe('the deployment-stream run against a peer error', () => {
  // The handler's own shape: the provisioning, its error read by `rethrowPeerError`, then the runtime's
  // retry decision (`isErrorRetryable`, with an attempt left of the run's DEPLOYMENT_STREAM_MAX_ATTEMPTS).
  const runAttempt = async (attempt: number, provision: () => Promise<unknown>): Promise<'succeeded' | 'retrying' | 'dlq'> => {
    try {
      await provision().catch(rethrowPeerError);
      return 'succeeded';
    } catch (error) {
      return isErrorRetryable(error) && attempt < DEPLOYMENT_STREAM_MAX_ATTEMPTS ? 'retrying' : 'dlq';
    }
  };

  it('retries a 502 and succeeds on the second attempt', async () => {
    const provision = vi.fn()
      .mockRejectedValueOnce(new TRPCError({ code: 'BAD_GATEWAY', message: 'OpenCTI GraphQL error: 502 Service Temporarily Unavailable' }))
      .mockResolvedValueOnce('kept');
    await expect(runAttempt(1, provision)).resolves.toBe('retrying');
    await expect(runAttempt(2, provision)).resolves.toBe('succeeded');
  });

  it('retries a peer down at every attempt until the last, then dead-letters it', async () => {
    const provision = vi.fn().mockRejectedValue(http(503));
    await expect(runAttempt(1, provision)).resolves.toBe('retrying');
    await expect(runAttempt(2, provision)).resolves.toBe('retrying');
    await expect(runAttempt(DEPLOYMENT_STREAM_MAX_ATTEMPTS, provision)).resolves.toBe('dlq');
  });

  it('never retries an authentication failure', async () => {
    const provision = vi.fn().mockRejectedValue(new TRPCError({ code: 'UNAUTHORIZED', message: 'OpenCTI GraphQL auth error (401)' }));
    await expect(runAttempt(1, provision)).resolves.toBe('dlq');
    expect(provision).toHaveBeenCalledTimes(1);
  });

  it('enqueues the job with three attempts', () => {
    expect(DEPLOYMENT_STREAM_MAX_ATTEMPTS).toBe(3);
  });
});
