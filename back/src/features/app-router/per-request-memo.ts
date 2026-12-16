import { unobserved } from '../events/query-dependency-index';

/**
 * Memoizes an asynchronous answer per request and key. A tRPC middleware runs once per call a
 * batched request carries, so an answer that cannot differ within one request would otherwise be
 * read again for each call. The memo hangs off the request object, so it dies with it and a change
 * lands on the next request; a pending answer is shared, a rejected one is kept for the request.
 *
 * The answer is read outside the query calls' observation: shared by every call of the request, its
 * reads would otherwise subscribe whichever call happened to run first, by its place in the batch.
 */
export const memoizePerRequest = <T>() => {
  const perRequest = new WeakMap<object, Map<string, Promise<T>>>();
  return (request: object, key: string, answer: () => Promise<T>): Promise<T> => {
    const perKey = perRequest.get(request) ?? new Map<string, Promise<T>>();
    perRequest.set(request, perKey);
    const answered = perKey.get(key);
    if (answered) {
      return answered;
    }
    const pending = unobserved(answer);
    perKey.set(key, pending);
    return pending;
  };
};
