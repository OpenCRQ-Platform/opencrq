import { describe, expect, it } from 'vitest';
import { easeInOutCubic, mix } from './column-graph-motion';

describe('easeInOutCubic', () => {
  it('starts and ends at rest, halfway at the middle', () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBe(0.5);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.1)).toBeLessThan(0.1);
  });
});

describe('mix', () => {
  it('runs from the first value to the second', () => {
    expect(mix(10, 20, 0)).toBe(10);
    expect(mix(10, 20, 0.25)).toBe(12.5);
    expect(mix(10, 20, 1)).toBe(20);
  });
});
