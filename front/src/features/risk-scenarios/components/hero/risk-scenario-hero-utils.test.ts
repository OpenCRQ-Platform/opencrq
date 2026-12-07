import { describe, expect, it } from 'vitest';
import { inputsChangedSinceRun, lastRunState } from './risk-scenario-hero-utils';

const RUN = { createdAt: '2026-12-06T14:45:00Z' };

describe('lastRunState', () => {
  it('should say a run is going on, whatever the latest run says', () => {
    expect(lastRunState({ latestRun: RUN, failed: false, isRunning: true, inputsChanged: true })).toBe('running');
    expect(lastRunState({ latestRun: undefined, failed: false, isRunning: true, inputsChanged: false })).toBe('running');
  });

  it('should wait for the latest run, and say it failed when its read did', () => {
    expect(lastRunState({ latestRun: undefined, failed: false, isRunning: false, inputsChanged: false })).toBe('pending');
    expect(lastRunState({ latestRun: undefined, failed: true, isRunning: false, inputsChanged: false })).toBe('failed');
  });

  it('should tell a scenario never simulated from one whose inputs changed since its run', () => {
    expect(lastRunState({ latestRun: null, failed: false, isRunning: false, inputsChanged: true })).toBe('never');
    expect(lastRunState({ latestRun: RUN, failed: false, isRunning: false, inputsChanged: true })).toBe('outdated');
    expect(lastRunState({ latestRun: RUN, failed: false, isRunning: false, inputsChanged: false })).toBe('current');
  });
});

describe('inputsChangedSinceRun', () => {
  it('should read an edited input from the outdated items only, never from a missing one', () => {
    expect(inputsChangedSinceRun([{ key: 'tef-stale' }])).toBe(true);
    expect(inputsChangedSinceRun([{ key: 'financial-stale' }])).toBe(true);
    expect(inputsChangedSinceRun([{ key: 'what-if-stale' }])).toBe(true);
    expect(inputsChangedSinceRun([{ key: 'tef' }, { key: 'loss-drivers' }, { key: 'no-mapped-asset' }])).toBe(false);
    expect(inputsChangedSinceRun([])).toBe(false);
  });
});
