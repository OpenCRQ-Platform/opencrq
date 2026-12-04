import { TRPCClientError } from '@trpc/client';
import { describe, expect, it } from 'vitest';
import { readByAddress } from './read-by-address';

const refusal = (code: string, zodError: unknown) => TRPCClientError.from({
  error: { message: 'refused', code: -32600, data: { code, zodError } },
});

describe('readByAddress', () => {
  it('should answer what the read answers', async () => {
    await expect(readByAddress(Promise.resolve({ id: 'a' }))).resolves.toEqual({ id: 'a' });
    await expect(readByAddress(Promise.resolve(null))).resolves.toBeNull();
  });

  it('should answer null when the procedure refuses the input', async () => {
    const malformedId = refusal('BAD_REQUEST', { errors: [], properties: { id: { errors: ['Invalid UUID'] } } });
    await expect(readByAddress(Promise.reject(malformedId))).resolves.toBeNull();
  });

  it('should rethrow a bad request the procedure raised itself', async () => {
    const raised = refusal('BAD_REQUEST', null);
    await expect(readByAddress(Promise.reject(raised))).rejects.toBe(raised);
  });

  it('should rethrow a response the procedure failed to validate', async () => {
    const invalidOutput = refusal('INTERNAL_SERVER_ERROR', { errors: [], properties: { name: { errors: ['Required'] } } });
    await expect(readByAddress(Promise.reject(invalidOutput))).rejects.toBe(invalidOutput);
  });

  it('should rethrow any other failure', async () => {
    const forbidden = refusal('FORBIDDEN', null);
    const network = new Error('offline');
    await expect(readByAddress(Promise.reject(forbidden))).rejects.toBe(forbidden);
    await expect(readByAddress(Promise.reject(network))).rejects.toBe(network);
  });
});
