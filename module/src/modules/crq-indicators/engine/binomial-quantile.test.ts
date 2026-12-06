import { describe, expect, it } from 'vitest';
import { binomialQuantile } from './binomial-quantile';

const cells = (size: number): Array<number> => Array.from({ length: size }, (_, index) => (index + 0.5) / size);

describe('binomialQuantile', () => {
  it('reads the cumulative masses of a small binomial exactly', () => {
    expect(binomialQuantile(2, 0.5, 0.2)).toBe(0);
    expect(binomialQuantile(2, 0.5, 0.25)).toBe(0);
    expect(binomialQuantile(2, 0.5, 0.5)).toBe(1);
    expect(binomialQuantile(2, 0.5, 0.76)).toBe(2);
  });

  it('reads no success at a probability of 0 or with no trial, and every trial at 1', () => {
    expect(binomialQuantile(5, 0, 0.99)).toBe(0);
    expect(binomialQuantile(0, 0.7, 0.99)).toBe(0);
    expect(binomialQuantile(5, 1, 0.01)).toBe(5);
  });

  it('has the binomial mean over stratified cells', () => {
    const draws = cells(1000).map((uniform) => binomialQuantile(9, 0.7, uniform));
    expect(draws.reduce((sum, draw) => sum + draw, 0) / draws.length).toBeCloseTo(9 * 0.7, 2);
  });

  it('holds on trials whose first mass underflows', () => {
    const draws = cells(1000).map((uniform) => binomialQuantile(5000, 0.7, uniform));
    expect(draws.reduce((sum, draw) => sum + draw, 0) / draws.length).toBeCloseTo(3500, 0);
    expect(Math.min(...draws)).toBeGreaterThan(3300);
  });

  it('never loses a success when the probability or the trials grow, on the same uniform', () => {
    for (const uniform of cells(200)) {
      expect(binomialQuantile(8, 0.7, uniform)).toBeGreaterThanOrEqual(binomialQuantile(8, 0.4, uniform));
      expect(binomialQuantile(9, 0.4, uniform)).toBeGreaterThanOrEqual(binomialQuantile(8, 0.4, uniform));
    }
  });
});
