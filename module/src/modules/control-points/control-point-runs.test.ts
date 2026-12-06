import { describe, expect, it } from 'vitest';
import type { RunVerdict } from './control-point-runs';
import { assetVerdictInRun, controlPointRunsOf } from './control-point-runs';

const verdict = (simulationId: string, supportingAssetId: string, value: RunVerdict['verdict'], checkedAt: string): RunVerdict =>
  ({ simulationId, supportingAssetId, verdict: value, checkedAt: new Date(checkedAt) });

describe('assetVerdictInRun', () => {
  it('should fail an asset one of whose checks failed, then pass one a check passed', () => {
    expect(assetVerdictInRun(['passed', 'failed'])).toBe('failed');
    expect(assetVerdictInRun(['skipped', 'passed'])).toBe('passed');
    expect(assetVerdictInRun(['skipped'])).toBe('skipped');
  });
});

describe('controlPointRunsOf', () => {
  it('should count each asset of a run once, newest run first, dated by its last check', () => {
    const runs = controlPointRunsOf([
      verdict('old', 'a', 'failed', '2026-11-01T06:00:00Z'),
      verdict('new', 'a', 'passed', '2026-12-01T06:00:00Z'),
      verdict('new', 'a', 'failed', '2026-12-01T06:05:00Z'),
      verdict('new', 'b', 'passed', '2026-12-01T06:01:00Z'),
      verdict('new', 'c', 'skipped', '2026-12-01T06:02:00Z'),
    ]);

    expect(runs).toEqual([
      { simulationId: 'new', ranAt: new Date('2026-12-01T06:05:00Z'), assets: 3, passed: 1, failed: 1, skipped: 1 },
      { simulationId: 'old', ranAt: new Date('2026-11-01T06:00:00Z'), assets: 1, passed: 0, failed: 1, skipped: 0 },
    ]);
  });

  it('should give no run for no verdict', () => {
    expect(controlPointRunsOf([])).toEqual([]);
  });
});
