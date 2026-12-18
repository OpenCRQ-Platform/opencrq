import { describe, expect, it } from 'vitest';
import { checkRunReadings, latestReasonOf, rerunLinkOf, testLinkOf } from './misconfiguration-reading-utils';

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

describe('latestReasonOf', () => {
  const source = (reason: string, testedAt: string | null, lastSeenAt: string) => ({ reason, evaluatedAt: testedAt === null ? null : new Date(testedAt), lastSeenAt: new Date(lastSeenAt) });

  it('reads the reason of the source that tested last, the first given on a tie, and nothing without a source', () => {
    expect(latestReasonOf([source('older', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'), source('latest', '2026-12-05T00:00:00Z', '2026-12-05T00:00:00Z')])).toBe('latest');
    expect(latestReasonOf([source('first', null, '2026-12-05T00:00:00Z'), source('second', '2026-12-05T00:00:00Z', '2026-12-01T00:00:00Z')])).toBe('first');
    expect(latestReasonOf([])).toBeNull();
  });
});

describe('testLinkOf', () => {
  it('opens the first source link that is a web address', () => {
    expect(testLinkOf([{ link: null }, { link: 'javascript:alert(1)' }, { link: 'https://a.example/1' }, { link: 'https://b.example/2' }])).toBe('https://a.example/1');
  });

  it('opens nothing without such a source', () => {
    expect(testLinkOf([])).toBeNull();
    expect(testLinkOf([{ link: null }, { link: 'not a url' }])).toBeNull();
  });
});

describe('rerunLinkOf', () => {
  it('relaunches the test from its OpenAEV scenario', () => {
    expect(rerunLinkOf('https://openaev.example.com', 'scenario-1')).toBe('https://openaev.example.com/admin/scenarios/scenario-1');
  });

  it('opens nothing without a scenario or an OpenAEV', () => {
    expect(rerunLinkOf('https://openaev.example.com', null)).toBeNull();
    expect(rerunLinkOf(null, 'scenario-1')).toBeNull();
  });
});
