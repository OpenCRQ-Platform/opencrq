import { describe, expect, it } from 'vitest';
import type { ObservationStatus } from '@app/module/client';
import { distinctById, OBSERVERS_SHOWN_MAX, observersOf, testTally } from './three-blocks-utils';

type Result = 'fail' | 'warning' | 'pass' | null;

const observation = (id: string, status: ObservationStatus, result: Result, observedAt: string) => ({ id, status, result, observedAt });

describe('observersOf', () => {
  it('lists the open lines first, the failed ones before the passed, the newest before the oldest', () => {
    const { shown } = observersOf([
      observation('closed-new', 'not_reported', null, '2026-12-17'),
      observation('passed', 'open', 'pass', '2026-12-16'),
      observation('failed-old', 'open', 'fail', '2026-12-01'),
      observation('failed-new', 'open', 'fail', '2026-12-10'),
    ]);
    expect(shown.map(({ id }) => id)).toEqual(['failed-new', 'failed-old', 'passed', 'closed-new']);
  });

  it(`cuts to ${OBSERVERS_SHOWN_MAX} lines and counts what is left, closed ones apart`, () => {
    const open = Array.from({ length: 5 }, (_, index) => observation(`open-${index}`, 'open', 'pass', `2026-12-0${index + 1}`));
    const { shown, hiddenCount, hiddenClosedCount } = observersOf([
      ...open,
      observation('closed', 'withdrawn', null, '2026-12-09'),
      observation('late', 'open', 'pass', '2026-11-01'),
    ]);
    expect(shown.every(({ status }) => status === 'open')).toBe(true);
    expect(hiddenCount).toBe(2);
    expect(hiddenClosedCount).toBe(1);
  });

  it('hides nothing below the cut', () => {
    expect(observersOf([observation('a', 'open', null, '2026-12-01')])).toMatchObject({ hiddenCount: 0, hiddenClosedCount: 0 });
  });
});

describe('testTally', () => {
  it('counts the open tests that held among the open tests that decided', () => {
    expect(testTally([
      observation('a', 'open', 'pass', '2026-12-01'),
      observation('b', 'open', 'fail', '2026-12-01'),
      observation('c', 'open', 'warning', '2026-12-01'),
      observation('d', 'retired', 'pass', '2026-12-01'),
      observation('e', 'open', null, '2026-12-01'),
    ])).toEqual({ prevented: 1, total: 2 });
  });
});

describe('distinctById', () => {
  it('keeps the first entry of each id', () => {
    expect(distinctById([{ id: 'a', n: 1 }, { id: 'b', n: 2 }, { id: 'a', n: 3 }])).toEqual([{ id: 'a', n: 1 }, { id: 'b', n: 2 }]);
  });
});
