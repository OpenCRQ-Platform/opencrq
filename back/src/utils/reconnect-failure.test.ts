import { describe, expect, it, vi } from 'vitest';
import { reconnectFailureLevel } from './reconnect-failure';
import { ReleaseFencedError } from './release-fence';

vi.mock('../config', () => ({
  pmConfig: { telemetry: undefined },
  getProcessName: vi.fn(() => 'test'),
}));

const dropped = new Error('Connection terminated unexpectedly');
const fenced = new ReleaseFencedError(
  { version: '0.261127.0', committedAt: 1_764_250_000 },
  { version: '0.261130.0', committedAt: 1_764_500_000 },
);

describe('a reconnection that failed', () => {
  it('should class its first failure as any error, the loss itself possibly', () => {
    expect(reconnectFailureLevel(dropped, 1)).toBe('warn');
    expect(reconnectFailureLevel(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }), 1)).toBe('error');
  });

  it('should be an error from its second failure on, whatever the message', () => {
    expect(reconnectFailureLevel(dropped, 2)).toBe('error');
  });

  it('should stay a warning when the release fence refused it, the process stopping', () => {
    expect(reconnectFailureLevel(fenced, 3)).toBe('warn');
  });
});
