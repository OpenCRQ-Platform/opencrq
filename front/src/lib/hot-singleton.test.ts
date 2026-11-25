import { describe, expect, it, vi } from 'vitest';
import { hotSingleton } from './hot-singleton';

describe('hotSingleton', () => {
  it('creates the value once and hands a re-evaluated module the same one', () => {
    const hot = { data: {} };
    const create = vi.fn(() => ({}));

    const first = hotSingleton(hot, 'router', create);
    const second = hotSingleton(hot, 'router', create);

    expect(second).toBe(first);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('keeps one value per key', () => {
    const hot = { data: {} };

    expect(hotSingleton(hot, 'a', () => 'a')).toBe('a');
    expect(hotSingleton(hot, 'b', () => 'b')).toBe('b');
  });

  it('creates the value every time without a hot context', () => {
    const create = vi.fn(() => ({}));

    expect(hotSingleton(undefined, 'router', create)).not.toBe(hotSingleton(undefined, 'router', create));
    expect(create).toHaveBeenCalledTimes(2);
  });
});
