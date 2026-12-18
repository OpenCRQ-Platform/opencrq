import { describe, expect, it } from 'vitest';
import { exposureOf, findingIsTest, observationResult, observationStatus } from './observation-status';

const reported = { withdrawn: false };

describe('findingIsTest', () => {
  it('reads a technique test, an attack cell and a check by its name as tests', () => {
    expect(findingIsTest({ mitreTechniqueId: 't1' })).toBe(true);
    expect(findingIsTest({ mitreTechniqueId: null, attackCapabilityId: 'edr' })).toBe(true);
    expect(findingIsTest({ mitreTechniqueId: null, checkName: 'tls 1.3 supported' })).toBe(true);
  });

  it('reads a finding with no technique, cell or check name as a defect', () => {
    expect(findingIsTest({ mitreTechniqueId: null })).toBe(false);
    expect(findingIsTest({ mitreTechniqueId: null, checkName: null })).toBe(false);
  });
});

describe('observationResult', () => {
  it('fails an exposed expectation and passes the other', () => {
    expect(observationResult(true, true)).toBe('fail');
    expect(observationResult(true, false)).toBe('pass');
  });

  it('reads no exposure as a test that could not tell', () => {
    expect(observationResult(true, null)).toBe('warning');
  });

  it('gives no result to a defect', () => {
    expect(observationResult(false, true)).toBeNull();
    expect(observationResult(false, false)).toBeNull();
  });
});

describe('exposureOf', () => {
  it('exposes on a fail and on a defect still reported, never on a pass', () => {
    expect(exposureOf({ status: 'open', result: 'fail' })).toBe(true);
    expect(exposureOf({ status: 'open', result: null })).toBe(true);
    expect(exposureOf({ status: 'open', result: 'pass' })).toBe(false);
  });

  it('says nothing of a test that could not tell, and nothing exposes once closed', () => {
    expect(exposureOf({ status: 'open', result: 'warning' })).toBeNull();
    expect(exposureOf({ status: 'retired', result: 'fail' })).toBe(false);
    expect(exposureOf({ status: 'fixed' })).toBe(false);
  });
});

describe('observationStatus', () => {
  it('keeps an expectation its source still reports open, whatever its result', () => {
    expect(observationStatus({ ...reported, expectation: true, exposed: true, reporting: true })).toBe('open');
    expect(observationStatus({ ...reported, expectation: true, exposed: false, reporting: true })).toBe('open');
  });

  it('retires an expectation its source no longer reports', () => {
    expect(observationStatus({ ...reported, expectation: true, exposed: true, reporting: false })).toBe('retired');
  });

  it('keeps an exposed defect its source still reports open', () => {
    expect(observationStatus({ ...reported, expectation: false, exposed: true, reporting: true })).toBe('open');
  });

  it('marks a defect its source no longer reports not reported', () => {
    expect(observationStatus({ ...reported, expectation: false, exposed: true, reporting: false })).toBe('not_reported');
  });

  it('marks a withdrawn observation withdrawn, whoever sent it, and one reported fixed fixed', () => {
    expect(observationStatus({ withdrawn: true, expectation: false, exposed: true, reporting: false })).toBe('withdrawn');
    expect(observationStatus({ withdrawn: false, expectation: false, exposed: false, reporting: true })).toBe('fixed');
  });
});
