import { describe, expect, it } from 'vitest';
import { createWarningThrottle } from './warning-throttle';

describe('createWarningThrottle', () => {
  it('claims an address once per interval', () => {
    let clock = 0;
    const claim = createWarningThrottle({ now: () => clock, intervalMs: 1000 });

    expect([claim('a'), claim('a'), claim('b')]).toEqual([true, false, true]);

    clock = 1000;

    expect(claim('a')).toBe(true);
  });

  it('refuses a new address while the map is full of recent ones, without forgetting them', () => {
    let clock = 0;
    const claim = createWarningThrottle({ now: () => clock, intervalMs: 1000, maxTrackedAddresses: 2 });
    claim('a');
    claim('b');

    expect(claim('c')).toBe(false);
    expect(claim('a')).toBe(false);

    clock = 500;

    expect([claim('d'), claim('e'), claim('a')]).toEqual([false, false, false]);
  });

  it('evicts the addresses past their interval to make room for a new one', () => {
    let clock = 0;
    const claim = createWarningThrottle({ now: () => clock, intervalMs: 1000, maxTrackedAddresses: 2 });
    claim('a');
    clock = 600;
    claim('b');
    clock = 1000;

    expect(claim('c')).toBe(true);
    expect(claim('b')).toBe(false);
    expect(claim('d')).toBe(false);
  });
});
