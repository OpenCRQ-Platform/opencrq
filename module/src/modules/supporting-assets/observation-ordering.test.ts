import { describe, expect, it } from 'vitest';
import { latestObservation, observationEffect, supersedesObservation } from './observation-ordering';

const at = (iso: string) => new Date(iso);
const t0 = at('2026-12-01T00:00:00Z');
const t1 = at('2026-12-02T00:00:00Z');

describe('supersedesObservation', () => {
  it('lets a later observation replace an earlier one, and never an older one', () => {
    expect(supersedesObservation({ observedAt: t1, status: 'fixed' }, { observedAt: t0, status: 'open' })).toBe(true);
    expect(supersedesObservation({ observedAt: t0, status: 'open' }, { observedAt: t1, status: 'fixed' })).toBe(false);
  });

  it('puts a fail over a pass at the same instant', () => {
    expect(supersedesObservation({ observedAt: t0, status: 'open', result: 'fail' }, { observedAt: t0, status: 'open', result: 'pass' })).toBe(true);
    expect(supersedesObservation({ observedAt: t0, status: 'open', result: 'pass' }, { observedAt: t0, status: 'open', result: 'fail' })).toBe(false);
  });

  it('puts the worst result first at the same instant: a fail, then a test that could not tell, then a pass', () => {
    expect(supersedesObservation({ observedAt: t0, status: 'open', result: 'warning' }, { observedAt: t0, status: 'open', result: 'pass' })).toBe(true);
    expect(supersedesObservation({ observedAt: t0, status: 'open', result: 'pass' }, { observedAt: t0, status: 'open', result: 'warning' })).toBe(false);
    expect(supersedesObservation({ observedAt: t0, status: 'open', result: 'fail' }, { observedAt: t0, status: 'open', result: 'warning' })).toBe(true);
    expect(supersedesObservation({ observedAt: t0, status: 'open', result: 'warning' }, { observedAt: t0, status: 'open', result: 'fail' })).toBe(false);
  });

  it('lets a later test that could not tell replace an earlier pass', () => {
    expect(supersedesObservation({ observedAt: t1, status: 'open', result: 'warning' }, { observedAt: t0, status: 'open', result: 'pass' })).toBe(true);
  });

  it('puts an open over a closing at the same instant', () => {
    expect(supersedesObservation({ observedAt: t0, status: 'open' }, { observedAt: t0, status: 'withdrawn' })).toBe(true);
    expect(supersedesObservation({ observedAt: t0, status: 'fixed' }, { observedAt: t0, status: 'open' })).toBe(false);
    expect(supersedesObservation({ observedAt: t0, status: 'retired' }, { observedAt: t0, status: 'open', result: 'pass' })).toBe(false);
  });

  it('lets a report reopen what a statement closed on a connector\'s observation, whatever its date, and never a withdrawal', () => {
    expect(supersedesObservation({ observedAt: t0, status: 'open' }, { observedAt: t1, status: 'not_reported', origin: 'connector' })).toBe(true);
    expect(supersedesObservation({ observedAt: t0, status: 'open', result: 'pass' }, { observedAt: t1, status: 'retired', origin: 'connector' })).toBe(true);
    expect(supersedesObservation({ observedAt: t0, status: 'open' }, { observedAt: t1, status: 'withdrawn', origin: 'connector' })).toBe(false);
  });

  it('keeps a closing a source sent itself against an older report', () => {
    expect(supersedesObservation({ observedAt: t0, status: 'open' }, { observedAt: t1, status: 'not_reported', origin: 'xtm_one' })).toBe(false);
  });

  it('lets the later of two equal observations stand', () => {
    expect(supersedesObservation({ observedAt: t0, status: 'open' }, { observedAt: t0, status: 'open' })).toBe(true);
  });
});

describe('latestObservation', () => {
  it('picks the observation that stands whatever the order it was sent in', () => {
    const fail = { observedAt: t0, status: 'open' as const, result: 'fail' as const };
    const pass = { observedAt: t0, status: 'open' as const, result: 'pass' as const };
    const later = { observedAt: t1, status: 'open' as const, result: 'pass' as const };
    expect(latestObservation([fail, pass])).toBe(fail);
    expect(latestObservation([pass, fail])).toBe(fail);
    expect(latestObservation([later, fail, pass])).toBe(later);
    expect(latestObservation([])).toBeUndefined();
  });
});

describe('observationEffect', () => {
  it('applies a first observation and one that supersedes the held one', () => {
    expect(observationEffect({ observedAt: t0, status: 'open' }, undefined)).toBe('apply');
    expect(observationEffect({ observedAt: t1, status: 'open' }, { observedAt: t0, status: 'open' })).toBe('apply');
  });

  it('only refreshes the last report of an observation older than the one held', () => {
    expect(observationEffect({ observedAt: t0, status: 'open' }, { observedAt: t1, status: 'open' })).toBe('refresh');
  });
});
