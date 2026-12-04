import { describe, expect, it } from 'vitest';
import { REFERENCE_CONFIG } from './constants';
import { REFERENCE_WIZARD_INPUTS } from './reference-fixture';
import { runRansomwareEngine } from './run';
import { drawWorlds } from './worlds';

const WORLDS = 20_000;

describe('the reference model', () => {
  const result = runRansomwareEngine(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, { worlds: WORLDS, seed: 'reference' });

  it('reproduces the mean of the loss within the Monte Carlo tolerance', () => {
    expect(result.ale.mean).toBeGreaterThan(13_480 * 0.98);
    expect(result.ale.mean).toBeLessThan(13_480 * 1.02);
  });

  it('reproduces the lower and upper deciles of the loss', () => {
    expect(result.ale.p10).toBeGreaterThan(8_450 * 0.98);
    expect(result.ale.p10).toBeLessThan(8_450 * 1.02);
    expect(result.ale.p90).toBeGreaterThan(19_047 * 0.98);
    expect(result.ale.p90).toBeLessThan(19_047 * 1.02);
  });

  it('draws attempts around the mean of the catalogue range', () => {
    const attempts = drawWorlds(REFERENCE_WIZARD_INPUTS, REFERENCE_CONFIG, WORLDS, 'reference').attempts;
    const mean = attempts.reduce((sum, value) => sum + value, 0) / WORLDS;
    expect(mean).toBeGreaterThan(0.0929 * 0.99);
    expect(mean).toBeLessThan(0.0929 * 1.01);
  });
});
