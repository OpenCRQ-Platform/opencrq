import { describe, expect, it } from 'vitest';
import type { ObservedVerdict } from './verdict-history';
import { loggedVerdicts } from './verdict-history';

const day = (n: number) => new Date(Date.UTC(2026, 11, n));

const technique = (n: number, isExposed: boolean | null): ObservedVerdict => ({ evaluatedAt: day(n), isExposed, mitreTechniqueId: 'technique-1' });
const check = (n: number, isExposed: boolean): ObservedVerdict => ({ ...technique(n, isExposed), mitreTechniqueId: null, misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'no_tls13' });
const cve = (n: number, isExposed: boolean): ObservedVerdict => ({ evaluatedAt: day(n), isExposed, mitreTechniqueId: null });

describe('loggedVerdicts', () => {
  it('logs the first verdict of a source', () => {
    expect(loggedVerdicts([technique(1, false)], undefined)).toEqual([technique(1, false)]);
  });

  it('logs every new run of a technique expectation and of a check, whatever its result', () => {
    expect(loggedVerdicts([technique(2, false)], { isExposed: false, evaluatedAt: day(1) })).toEqual([technique(2, false)]);
    expect(loggedVerdicts([check(2, true)], { isExposed: true, evaluatedAt: day(1) })).toEqual([check(2, true)]);
  });

  it('logs each run of one batch newer than the verdict held', () => {
    expect(loggedVerdicts([technique(3, false), technique(2, false)], { isExposed: false, evaluatedAt: day(1) })).toEqual([technique(2, false), technique(3, false)]);
  });

  it('logs nothing for a replay of the run held, nor for a run older than it', () => {
    expect(loggedVerdicts([technique(2, false)], { isExposed: false, evaluatedAt: day(2) })).toEqual([]);
    expect(loggedVerdicts([check(2, false)], { isExposed: false, evaluatedAt: day(2) })).toEqual([]);
    expect(loggedVerdicts([technique(1, true)], { isExposed: false, evaluatedAt: day(2) })).toEqual([]);
    expect(loggedVerdicts([check(1, true)], { isExposed: false, evaluatedAt: day(2) })).toEqual([]);
  });

  it('logs a fail of the instant held over its pass, and never a pass over its fail', () => {
    expect(loggedVerdicts([technique(2, true)], { isExposed: false, evaluatedAt: day(2) })).toEqual([technique(2, true)]);
    expect(loggedVerdicts([technique(2, false)], { isExposed: true, evaluatedAt: day(2) })).toEqual([]);
    expect(loggedVerdicts([technique(2, false), technique(2, true)], undefined)).toEqual([technique(2, true)]);
  });

  it('logs a test that could not tell, and puts it between a fail and a pass of the same instant', () => {
    expect(loggedVerdicts([technique(2, null)], { isExposed: false, evaluatedAt: day(1) })).toEqual([technique(2, null)]);
    expect(loggedVerdicts([technique(2, null)], { isExposed: false, evaluatedAt: day(2) })).toEqual([technique(2, null)]);
    expect(loggedVerdicts([technique(2, null)], { isExposed: true, evaluatedAt: day(2) })).toEqual([]);
    expect(loggedVerdicts([technique(2, false), technique(2, null)], undefined)).toEqual([technique(2, null)]);
  });

  it('logs a defect only when its verdict changes', () => {
    expect(loggedVerdicts([cve(2, true)], { isExposed: true, evaluatedAt: day(1) })).toEqual([]);
    expect(loggedVerdicts([cve(2, false)], { isExposed: true, evaluatedAt: day(1) })).toEqual([cve(2, false)]);
  });
});
