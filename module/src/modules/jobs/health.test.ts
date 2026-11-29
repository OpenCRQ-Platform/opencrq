import { describe, expect, it } from 'vitest';
import { deriveJobHealth, tenantJobHealths } from './health';

describe('deriveJobHealth', () => {
  it('reads running while a run is running, whatever the last terminal run was', () => {
    expect(deriveJobHealth({ activeRunStatus: 'running', lastTerminalRunStatus: null })).toBe('running');
  });

  it('reads queued while a run is queued, whatever the last terminal run was', () => {
    expect(deriveJobHealth({ activeRunStatus: 'queued', lastTerminalRunStatus: null })).toBe('queued');
  });

  it('reads never ran when nothing is active and nothing has ever finished', () => {
    expect(deriveJobHealth({ activeRunStatus: null, lastTerminalRunStatus: null })).toBe('never_ran');
  });

  it('reads healthy when the last run succeeded', () => {
    expect(deriveJobHealth({ activeRunStatus: null, lastTerminalRunStatus: 'succeeded' })).toBe('healthy');
  });

  it('reads healthy when the last run ended partial, having handed the rest to a continuation', () => {
    expect(deriveJobHealth({ activeRunStatus: null, lastTerminalRunStatus: 'partial' })).toBe('healthy');
  });

  it('reads failing when the last run reached the dead-letter queue', () => {
    expect(deriveJobHealth({ activeRunStatus: null, lastTerminalRunStatus: 'dlq' })).toBe('failing');
  });

  it('reads healthy when the last run was cancelled, a cancellation not being a failure', () => {
    expect(deriveJobHealth({ activeRunStatus: null, lastTerminalRunStatus: 'cancelled' })).toBe('healthy');
  });

  it('reads running on a running run even when the last terminal run reached the dead-letter queue', () => {
    expect(deriveJobHealth({ activeRunStatus: 'running', lastTerminalRunStatus: 'dlq' })).toBe('running');
  });

  it('reads queued on a queued run even when the last terminal run reached the dead-letter queue', () => {
    expect(deriveJobHealth({ activeRunStatus: 'queued', lastTerminalRunStatus: 'dlq' })).toBe('queued');
  });
});

describe('tenantJobHealths', () => {
  it('keeps a kind failing in one tenant and healthy in another as two rows, so the failing tenant is named', () => {
    expect(tenantJobHealths([
      { kind: 'recompute', tenantId: 'b', health: 'healthy' },
      { kind: 'recompute', tenantId: 'a', health: 'failing' },
    ])).toEqual([
      { kind: 'recompute', tenantId: 'a', health: 'failing' },
      { kind: 'recompute', tenantId: 'b', health: 'healthy' },
    ]);
  });

  it('sorts by kind, then tenant', () => {
    expect(tenantJobHealths([
      { kind: 'sync', tenantId: 'b' },
      { kind: 'alpha', tenantId: 'b' },
      { kind: 'sync', tenantId: 'a' },
    ]).map(({ kind, tenantId }) => `${kind}@${tenantId}`)).toEqual(['alpha@b', 'sync@a', 'sync@b']);
  });

  it('answers nothing for no tenant', () => {
    expect(tenantJobHealths([])).toEqual([]);
  });
});
