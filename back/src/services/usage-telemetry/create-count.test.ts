import { describe, expect, it, vi } from 'vitest';
import type { UsageTelemetryStorage } from './usage-storage';
import { createCount } from './create-count';

const storageOf = (increment: UsageTelemetryStorage['increment']): UsageTelemetryStorage => ({
  increment,
  readDays: vi.fn(),
  deleteDaysBeyond: vi.fn(),
  takeLease: vi.fn(),
  recordAttempt: vi.fn(),
  readStatus: vi.fn(),
});

const build = (overrides: Partial<Parameters<typeof createCount>[0]> = {}) => {
  const increment = vi.fn().mockResolvedValue(undefined);
  const onError = vi.fn();
  const count = createCount({
    isEnabled: () => true,
    storage: () => storageOf(increment),
    onError,
    ...overrides,
  });
  return { count, increment, onError };
};

describe('count', () => {
  it('adds one to the series', () => {
    const { count, increment } = build();

    count('user_sign_ins_by_day');

    expect(increment).toHaveBeenCalledExactlyOnceWith('user_sign_ins_by_day', undefined);
  });

  it('adds a batch to the row of a label', () => {
    const { count, increment } = build();

    count('pages_opened_by_day', { label: '/platform', by: 3 });

    expect(increment).toHaveBeenCalledExactlyOnceWith('pages_opened_by_day', { label: '/platform', by: 3 });
  });

  it('counts nothing once the operator has turned the usage telemetry off', () => {
    const { count, increment } = build({ isEnabled: () => false });

    count('user_sign_ins_by_day');

    expect(increment).not.toHaveBeenCalled();
  });

  it('never rejects when the database refuses the increment, and reports it', async () => {
    const failure = new Error('db down');
    const { count, onError } = build({ storage: () => storageOf(() => Promise.reject(failure)) });

    expect(count('risk_scenarios_created_by_day')).toBeUndefined();
    await new Promise((resolve) => setImmediate(resolve));

    expect(onError).toHaveBeenCalledExactlyOnceWith(failure, 'risk_scenarios_created_by_day');
  });

  it('never throws when the storage is not ready, and reports it', () => {
    const failure = new Error('not connected');
    const { count, onError } = build({ storage: () => {
      throw failure;
    } });

    expect(() => count('crq_simulations_launched_by_day')).not.toThrow();

    expect(onError).toHaveBeenCalledExactlyOnceWith(failure, 'crq_simulations_launched_by_day');
  });
});
