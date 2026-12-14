import { describe, expect, it } from 'vitest';
import { createInFlightGate, createRateLimiter } from './rate-limiter';

describe('createRateLimiter', () => {
  it('lets the capacity through, then says how long until the next call', () => {
    let now = 0;
    const limiter = createRateLimiter({ capacity: 60, windowMs: 60_000, now: () => now });
    for (let call = 0; call < 60; call++) {
      expect(limiter.take('source')).toBe(0);
    }
    expect(limiter.take('source')).toBe(1000);
    now = 1000;
    expect(limiter.take('source')).toBe(0);
    expect(limiter.take('source')).toBe(1000);
  });

  it('keeps one bucket per key', () => {
    const limiter = createRateLimiter({ capacity: 1, windowMs: 60_000, now: () => 0 });
    expect(limiter.take('a')).toBe(0);
    expect(limiter.take('a')).toBeGreaterThan(0);
    expect(limiter.take('b')).toBe(0);
  });
});

describe('createInFlightGate', () => {
  it('holds up to its maximum per key, and a place again once one leaves', () => {
    const gate = createInFlightGate({ max: 2 });
    expect(gate.enter('a')).toBe(true);
    expect(gate.enter('a')).toBe(true);
    expect(gate.enter('a')).toBe(false);
    expect(gate.enter('b')).toBe(true);
    gate.leave('a');
    expect(gate.enter('a')).toBe(true);
    expect(gate.enter('a')).toBe(false);
  });
});
