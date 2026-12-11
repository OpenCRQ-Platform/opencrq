import { describe, expect, it } from 'vitest';
import { checkRunReadings, rerunLinkOf, testLinkOf } from './misconfiguration-reading-utils';

const runs = (...exposed: Array<boolean>) => exposed.map((isExposed) => ({ isExposed }));

describe('checkRunReadings', () => {
  it('reads each run against the one before it, newest first', () => {
    expect(checkRunReadings(runs(true, true, false, false), true)).toEqual(['failed-again', 'failed', 'passed-again', 'first-passed']);
    expect(checkRunReadings(runs(false, true), true)).toEqual(['passed', 'first-failed']);
  });

  it('reads the oldest run as a first test only when no older run was left out', () => {
    expect(checkRunReadings(runs(false, true), false)).toEqual(['passed', 'failed']);
    expect(checkRunReadings(runs(false), false)).toEqual(['passed']);
  });

  it('reads no run as nothing', () => {
    expect(checkRunReadings([], true)).toEqual([]);
  });
});

describe('OpenAEV links of a misconfiguration', () => {
  const links = { scenario: 'scenario', simulation: 'simulation', inject: 'inject', finding: 'finding' };

  it('opens the test at its inject and reruns it from its scenario', () => {
    expect(testLinkOf(links)).toBe('inject');
    expect(rerunLinkOf(links)).toBe('scenario');
  });

  it('falls back on what a link can be built for', () => {
    expect(testLinkOf({ finding: 'finding' })).toBe('finding');
    expect(rerunLinkOf({ simulation: 'simulation', inject: 'inject' })).toBe('simulation');
    expect(rerunLinkOf({ inject: 'inject' })).toBe('inject');
    expect(rerunLinkOf({ finding: 'finding' })).toBeNull();
  });
});
