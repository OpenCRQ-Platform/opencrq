/**
 * Runs `task`, calling `onExpired` and aborting the signal it is handed if it has not settled within
 * `deadlineMs`. The deadline is cleared once `task` settles, so a process held open afterwards, as a
 * process manager waiting to be stopped is, is not cut short by it.
 */
export const runWithDeadline = async (task: (signal: AbortSignal) => Promise<void>, deadlineMs: number, onExpired: () => void): Promise<void> => {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
    onExpired();
  }, deadlineMs).unref();
  try {
    await task(controller.signal);
  } finally {
    clearTimeout(timer);
  }
};
