import type { DrizzleDB } from '@app/module';
import { describe, expect, it, vi } from 'vitest';
import { DAILY_SERIES } from '../../services/usage-telemetry';
import { COUNT_GAUGES, EDITION_GAUGE, readInventory } from './usage-inventory';

// The barrel also holds `count`, which reads the configuration and the database engine.
vi.mock('../../services/usage-telemetry/usage-count', () => ({}));

const buildDb = (
  behavior: (gaugeIndex: number) => number | Error,
  onWhere?: (gaugeIndex: number) => void,
): DrizzleDB => {
  let call = 0;
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test mock, object literal satisfies DrizzleDB select/from/where chain in practice
  return {
    select: () => ({
      from: () => {
        const index = call;
        call += 1;
        const run = () => {
          const result = behavior(index);
          if (result instanceof Error) {
            return Promise.reject(result);
          }
          return Promise.resolve([{ value: result }]);
        };
        // Filtered gauges chain `.where(filter)`; unfiltered ones await the
        // query builder directly, so the mock is a thenable with a `where`.
        return {
          where: () => {
            onWhere?.(index);
            return run();
          },
          then: (onFulfilled: (value: unknown) => unknown, onRejected: (reason: unknown) => unknown) =>
            run().then(onFulfilled, onRejected),
        };
      },
    }),
  } as unknown as DrizzleDB;
};

describe('usage inventory', () => {
  it('names every exported series in snake case, without a product prefix, once', () => {
    const counts = COUNT_GAUGES.map(({ name }) => name);
    const names = [EDITION_GAUGE.name, ...counts, ...DAILY_SERIES.map(({ name }) => name)];
    for (const name of counts) {
      expect(name).toMatch(/_count$/);
    }
    for (const name of names) {
      expect(name).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(name, 'the analytics warehouse adds the product prefix').not.toMatch(/^(opencrq|ocrq)_/);
    }
    expect(new Set(names).size).toBe(names.length);
  });

  it('counts the configured integrations of every connector source', () => {
    expect(COUNT_GAUGES.map(({ name }) => name)).toEqual(expect.arrayContaining([
      'integration_nist_count',
      'integration_microsoft_graph_count',
      'integration_openaev_count',
    ]));
  });

  it('reads every count', async () => {
    const counts = await readInventory(buildDb((index) => index + 10));

    expect(counts.map(({ name, value }) => [name, value])).toEqual(COUNT_GAUGES.map(({ name }, index) => [name, index + 10]));
  });

  it('leaves a count that fails out of the inventory, and reports it', async () => {
    const onError = vi.fn();

    const counts = await readInventory(buildDb((index) => (index === 0 ? new Error('db down') : 7)), onError);

    expect(counts.map(({ name }) => name)).toEqual(COUNT_GAUGES.slice(1).map(({ name }) => name));
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(expect.any(Error), COUNT_GAUGES[0].name);
  });

  it('applies the filter of filtered counts and skips it for plain counts', async () => {
    const whereCalls: Array<number> = [];
    await readInventory(buildDb(() => 1, (index) => whereCalls.push(index)));
    const filteredIndexes = COUNT_GAUGES
      .map(({ filter }, index) => (filter ? index : -1))
      .filter((index) => index >= 0);
    expect(filteredIndexes.length).toBeGreaterThan(0);
    expect(whereCalls).toEqual(filteredIndexes);
  });
});
