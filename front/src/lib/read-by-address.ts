import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { TRPCClientError } from '@trpc/client';

const isClientError = (error: unknown): error is TRPCClientError<TRPCRouter> => error instanceof TRPCClientError;

/** The procedure refused its input's shape, as opposed to a refusal its own logic raised. */
const isInputRefusal = (error: unknown): boolean => (
  isClientError(error) && error.data?.code === 'BAD_REQUEST' && error.data.zodError != null
);

/**
 * Awaits a read whose whole input comes from the address. An input the procedure refuses names
 * nothing, so it answers `null`, as an unknown id does, and the caller's not-found path covers both.
 */
export const readByAddress = async <T>(read: Promise<T>): Promise<T | null> => {
  try {
    return await read;
  } catch (error) {
    if (isInputRefusal(error)) {
      return null;
    }
    throw error;
  }
};
