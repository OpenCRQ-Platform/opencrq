import { describe, expect, it } from 'vitest';
import { createBinomialTables } from './binomial-quantile';

const cells = (size: number): Array<number> => Array.from({ length: size }, (_, index) => (index + 0.5) / size);

/** The quantile as a plain scan of the cumulative masses, the reference the tables' search must equal. */
const scannedQuantile = (trials: number, probability: number, uniform: number): number => {
  const masses = Array.from({ length: trials + 1 }, (_, k) => {
    let mass = 1;
    for (let index = 0; index < k; index += 1) {
      mass *= (trials - index) / (index + 1);
    }
    return mass * probability ** k * (1 - probability) ** (trials - k);
  });
  let cumulative = 0;
  for (let k = 0; k < trials; k += 1) {
    cumulative += masses[k];
    if (uniform <= cumulative) {
      return k;
    }
  }
  return trials;
};

describe('the binomial tables', () => {
  it('read the cumulative masses of a small binomial exactly', () => {
    const { quantile } = createBinomialTables();
    expect(quantile(2, 0.5, 0.2)).toBe(0);
    expect(quantile(2, 0.5, 0.25)).toBe(0);
    expect(quantile(2, 0.5, 0.5)).toBe(1);
    expect(quantile(2, 0.5, 0.76)).toBe(2);
  });

  it('read no success at a probability of 0 or with no trial, and every trial at 1', () => {
    const { quantile } = createBinomialTables();
    expect(quantile(5, 0, 0.99)).toBe(0);
    expect(quantile(0, 0.7, 0.99)).toBe(0);
    expect(quantile(5, 1, 0.01)).toBe(5);
  });

  it('find by search what a scan of the cumulative masses finds', () => {
    const { quantile } = createBinomialTables();
    for (const [trials, probability] of [[1, 0.4], [7, 0.7], [40, 0.4], [41, 1 / 3]] as const) {
      for (const uniform of cells(500)) {
        expect(quantile(trials, probability, uniform)).toBe(scannedQuantile(trials, probability, uniform));
      }
    }
  });

  it('have the binomial mean over stratified cells', () => {
    const { quantile } = createBinomialTables();
    const draws = cells(1000).map((uniform) => quantile(9, 0.7, uniform));
    expect(draws.reduce((sum, draw) => sum + draw, 0) / draws.length).toBeCloseTo(9 * 0.7, 2);
  });

  it('hold on trials whose first mass underflows', () => {
    const { quantile } = createBinomialTables();
    const draws = cells(1000).map((uniform) => quantile(5000, 0.7, uniform));
    expect(draws.reduce((sum, draw) => sum + draw, 0) / draws.length).toBeCloseTo(3500, 0);
    expect(Math.min(...draws)).toBeGreaterThan(3300);
  });

  it('never lose a success when the probability or the trials grow, on the same uniform', () => {
    const { quantile } = createBinomialTables();
    for (const uniform of cells(200)) {
      expect(quantile(8, 0.7, uniform)).toBeGreaterThanOrEqual(quantile(8, 0.4, uniform));
      expect(quantile(9, 0.4, uniform)).toBeGreaterThanOrEqual(quantile(8, 0.4, uniform));
    }
  });
});
