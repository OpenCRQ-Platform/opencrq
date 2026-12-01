import type { DrizzleDB } from '@app/module';
import type { DailySeries, UsageTelemetryStorage } from '../../services/usage-telemetry';
import { describe, expect, it, vi } from 'vitest';
import { runExportTick, seriesReader } from './usage-sender';

// The barrel also holds `count`, which reads the configuration and the database engine.
vi.mock('../../services/usage-telemetry/usage-count', () => ({}));

const counter = (name: string): DailySeries => ({ name, description: name, kind: 'counter' });

const storageOf = (overrides: Partial<UsageTelemetryStorage>): UsageTelemetryStorage => ({
  increment: vi.fn(),
  readDays: vi.fn(),
  deleteDaysBeyond: vi.fn(),
  takeLease: vi.fn(),
  recordAttempt: vi.fn(),
  readStatus: vi.fn(),
  ...overrides,
});

const build = ({ lease = true, reachable = true, sent = true }: { lease?: boolean, reachable?: boolean, sent?: boolean } = {}) => {
  const storage = {
    takeLease: vi.fn().mockResolvedValue(lease),
    deleteDaysBeyond: vi.fn().mockResolvedValue(undefined),
    recordAttempt: vi.fn().mockResolvedValue(undefined),
  };
  const deps = {
    storage: storageOf(storage),
    intervalMs: 6 * 60 * 60 * 1000,
    probe: vi.fn().mockResolvedValue(reachable),
    readInventory: vi.fn().mockResolvedValue([{ name: 'total_users_count', description: '', value: 3 }]),
    readSeries: vi.fn((series: DailySeries) => Promise.resolve([{ day: '2026-12-01', value: series.name.length }])),
    send: vi.fn().mockResolvedValue(sent),
    catalogue: [counter('a_by_day'), counter('bb_by_day')],
    now: () => new Date('2026-12-01T06:00:00.000Z'),
    onBookkeepingError: vi.fn(),
    onSeriesError: vi.fn(),
  };
  return { storage, deps };
};

describe('runExportTick', () => {
  it('goes no further than the lease when another process holds it', async () => {
    const { deps, storage } = build({ lease: false });

    expect(await runExportTick(deps)).toBe('not-leader');

    expect(storage.takeLease).toHaveBeenCalledExactlyOnceWith(deps.intervalMs);
    expect(deps.probe).not.toHaveBeenCalled();
    expect(deps.send).not.toHaveBeenCalled();
    expect(storage.recordAttempt).not.toHaveBeenCalled();
  });

  it('exports the inventory and every series, then records the success', async () => {
    const { deps, storage } = build();

    expect(await runExportTick(deps)).toBe('sent');

    expect(deps.send).toHaveBeenCalledExactlyOnceWith(
      [{ name: 'total_users_count', description: '', value: 3 }],
      [
        { name: 'a_by_day', description: 'a_by_day', days: [{ day: '2026-12-01', value: 8 }] },
        { name: 'bb_by_day', description: 'bb_by_day', days: [{ day: '2026-12-01', value: 9 }] },
      ],
    );
    expect(storage.recordAttempt).toHaveBeenCalledExactlyOnceWith('sent', new Date('2026-12-01T06:00:00.000Z'));
  });

  it('records an unreachable collector without reading or sending anything', async () => {
    const { deps, storage } = build({ reachable: false });

    expect(await runExportTick(deps)).toBe('unreachable');

    expect(deps.readInventory).not.toHaveBeenCalled();
    expect(deps.send).not.toHaveBeenCalled();
    expect(storage.recordAttempt).toHaveBeenCalledExactlyOnceWith('unreachable', new Date('2026-12-01T06:00:00.000Z'));
  });

  it('records an unreachable collector when the export itself is refused', async () => {
    const { deps, storage } = build({ sent: false });

    expect(await runExportTick(deps)).toBe('unreachable');

    expect(storage.recordAttempt).toHaveBeenCalledExactlyOnceWith('unreachable', new Date('2026-12-01T06:00:00.000Z'));
  });

  it('drops the counter days past the 40 it keeps, whatever the collector answers', async () => {
    const { deps, storage } = build({ reachable: false });

    await runExportTick(deps);

    expect(storage.deleteDaysBeyond).toHaveBeenCalledExactlyOnceWith(40);
  });

  it('purges after the attempt is recorded, so that housekeeping never comes before the export', async () => {
    const { deps, storage } = build();

    await runExportTick(deps);

    expect(storage.recordAttempt.mock.invocationCallOrder[0]).toBeLessThan(storage.deleteDaysBeyond.mock.invocationCallOrder[0]);
    expect(deps.send.mock.invocationCallOrder[0]).toBeLessThan(storage.deleteDaysBeyond.mock.invocationCallOrder[0]);
  });

  it('still exports and records the attempt when the purge fails, and reports the purge', async () => {
    const { deps, storage } = build();
    const failure = new Error('purge refused');
    storage.deleteDaysBeyond.mockRejectedValue(failure);

    expect(await runExportTick(deps)).toBe('sent');

    expect(deps.send).toHaveBeenCalledOnce();
    expect(storage.recordAttempt).toHaveBeenCalledExactlyOnceWith('sent', new Date('2026-12-01T06:00:00.000Z'));
    expect(deps.onBookkeepingError).toHaveBeenCalledExactlyOnceWith(failure);
  });

  it('leaves a series whose read fails out of the export, reports it and still records the success', async () => {
    const { deps, storage } = build();
    const failure = new Error('first runs unreadable');
    deps.readSeries.mockImplementation((series: DailySeries) =>
      series.name === 'a_by_day' ? Promise.reject(failure) : Promise.resolve([{ day: '2026-12-01', value: 2 }]));

    expect(await runExportTick(deps)).toBe('sent');

    expect(deps.send).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      [{ name: 'bb_by_day', description: 'bb_by_day', labelName: undefined, days: [{ day: '2026-12-01', value: 2 }] }],
    );
    expect(deps.onSeriesError).toHaveBeenCalledExactlyOnceWith(failure, 'a_by_day');
    expect(storage.recordAttempt).toHaveBeenCalledExactlyOnceWith('sent', new Date('2026-12-01T06:00:00.000Z'));
  });

  it.each([
    ['the inventory', (deps: ReturnType<typeof build>['deps'], failure: Error) => deps.readInventory.mockRejectedValue(failure)],
    ['the send', (deps: ReturnType<typeof build>['deps'], failure: Error) => deps.send.mockRejectedValue(failure)],
  ])('records a failed attempt, purges and rethrows when %s fails', async (_step, breakStep) => {
    const { deps, storage } = build();
    const failure = new Error('step refused');
    breakStep(deps, failure);

    await expect(runExportTick(deps)).rejects.toBe(failure);

    expect(storage.recordAttempt).toHaveBeenCalledExactlyOnceWith('failed', new Date('2026-12-01T06:00:00.000Z'));
    expect(storage.deleteDaysBeyond).toHaveBeenCalledExactlyOnceWith(40);
  });

  it('rethrows the step\'s own error when the failed attempt cannot be recorded either', async () => {
    const { deps, storage } = build();
    const failure = new Error('inventory unreadable');
    const bookkeepingFailure = new Error('database down');
    deps.readInventory.mockRejectedValue(failure);
    storage.recordAttempt.mockRejectedValue(bookkeepingFailure);

    await expect(runExportTick(deps)).rejects.toBe(failure);

    expect(deps.onBookkeepingError).toHaveBeenCalledExactlyOnceWith(bookkeepingFailure);
    expect(storage.deleteDaysBeyond).toHaveBeenCalledOnce();
  });
});

describe('seriesReader', () => {
  it('reads the last 30 days of a counter from the storage and runs the query of a read-back series', async () => {
    const readDays = vi.fn().mockResolvedValue([{ day: '2026-12-01', value: 1 }]);
    const read = vi.fn().mockResolvedValue([{ day: '2026-11-30', value: 2 }]);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test double: only its identity is checked
    const db = {} as DrizzleDB;
    const reader = seriesReader(storageOf({ readDays }), db);

    expect(await reader(counter('a_by_day'))).toEqual([{ day: '2026-12-01', value: 1 }]);
    expect(await reader({ name: 'b_by_day', description: '', kind: 'read-back', read })).toEqual([{ day: '2026-11-30', value: 2 }]);

    expect(readDays).toHaveBeenCalledExactlyOnceWith('a_by_day', 30);
    expect(read).toHaveBeenCalledExactlyOnceWith(db);
  });
});
