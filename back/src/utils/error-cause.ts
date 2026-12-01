// Deep enough for a query error wrapping a connection's failure, bounded against a cyclic cause.
const MAX_CAUSE_DEPTH = 5;

/** Whether `error`, or an error in its `cause` chain, matches `predicate`. */
export const hasCause = (error: unknown, predicate: (cause: Error) => boolean): boolean => {
  let current = error;
  for (let depth = 0; depth <= MAX_CAUSE_DEPTH && current instanceof Error; depth++) {
    if (predicate(current)) {
      return true;
    }
    current = current.cause;
  }
  return false;
};
