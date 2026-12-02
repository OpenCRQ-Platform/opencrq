import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  config: vi.fn(),
  increment: vi.fn(),
}));

vi.mock('../../config', () => ({ config: mocks.config }));
vi.mock('../../engines/db', () => ({ dbEngine: { db: {} } }));
vi.mock('../../utils/logger', () => ({ createLogger: () => ({ logFromError: vi.fn() }) }));
vi.mock('./usage-storage-postgres', () => ({ createPostgresUsageStorage: () => ({ increment: mocks.increment }) }));

const { count, isUsageTelemetryEnabled } = await import('./usage-count');

describe('the usage telemetry opt-out', () => {
  beforeEach(() => {
    mocks.config.mockReset();
    mocks.increment.mockReset().mockResolvedValue(undefined);
  });

  it.each([
    ['the telemetry block is absent', {}],
    ['telemetry.usage.enabled is true', { telemetry: { usage: { enabled: true, tags: '' } } }],
  ])('counts when %s', (_case, parsedConfig) => {
    mocks.config.mockReturnValue(parsedConfig);

    count('user_sign_ins_by_day');

    expect(isUsageTelemetryEnabled()).toBe(true);
    expect(mocks.increment).toHaveBeenCalledExactlyOnceWith('user_sign_ins_by_day', undefined);
  });

  it('counts nothing when the operator turned the usage telemetry off', () => {
    mocks.config.mockReturnValue({ telemetry: { usage: { enabled: false, tags: '' } } });

    count('user_sign_ins_by_day');

    expect(isUsageTelemetryEnabled()).toBe(false);
    expect(mocks.increment).not.toHaveBeenCalled();
  });
});
