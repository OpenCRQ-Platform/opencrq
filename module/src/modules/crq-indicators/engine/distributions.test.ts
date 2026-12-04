import { describe, expect, it } from 'vitest';
import { logNormalFromP5P95, logNormalQuantile } from './distributions';

describe('logNormalFromP5P95', () => {
  it('gives back p5 and p95 at the 5 % and 95 % quantiles', () => {
    const { mu, sigma } = logNormalFromP5P95(0.04, 0.18);
    expect(logNormalQuantile(mu, sigma, 0.05)).toBeCloseTo(0.04, 9);
    expect(logNormalQuantile(mu, sigma, 0.95)).toBeCloseTo(0.18, 9);
  });

  it('puts the median at the geometric mean of the bounds', () => {
    const { mu, sigma } = logNormalFromP5P95(2, 50);
    expect(logNormalQuantile(mu, sigma, 0.5)).toBeCloseTo(Math.sqrt(2 * 50), 9);
  });

  it('collapses to the bound when both are equal', () => {
    const { mu, sigma } = logNormalFromP5P95(3, 3);
    expect(sigma).toBe(0);
    expect(logNormalQuantile(mu, sigma, 0.2)).toBeCloseTo(3, 12);
  });

  it('throws a RangeError on invalid bounds', () => {
    expect(() => logNormalFromP5P95(0, 1)).toThrow(RangeError);
    expect(() => logNormalFromP5P95(-1, 1)).toThrow(RangeError);
    expect(() => logNormalFromP5P95(5, 1)).toThrow(RangeError);
  });

  it('is increasing in the probability', () => {
    const { mu, sigma } = logNormalFromP5P95(1, 10);
    let previous = 0;
    for (const probability of [0.001, 0.01, 0.1, 0.5, 0.9, 0.99, 0.999]) {
      const value = logNormalQuantile(mu, sigma, probability);
      expect(value).toBeGreaterThan(previous);
      previous = value;
    }
  });
});
