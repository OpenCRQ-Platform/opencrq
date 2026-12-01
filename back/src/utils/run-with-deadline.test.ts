import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runWithDeadline } from './run-with-deadline';

describe('a task run with a deadline', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should leave the process alone once the task has settled, however long it stays up after', async () => {
    const onExpired = vi.fn();

    await runWithDeadline(() => Promise.resolve(), 30_000, onExpired);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(onExpired).not.toHaveBeenCalled();
  });

  it('should abort a task that outlives the deadline, and say so', async () => {
    const onExpired = vi.fn();
    let aborted = false;

    void runWithDeadline((signal) => new Promise<void>(() => {
      signal.addEventListener('abort', () => {
        aborted = true;
      });
    }), 30_000, onExpired);
    await vi.advanceTimersByTimeAsync(30_000);

    expect(onExpired).toHaveBeenCalledTimes(1);
    expect(aborted).toBe(true);
  });
});
