import { describe, expect, it } from 'vitest';
import { findingIsExpectation, observationResult, observationStatus } from './observation-status';

const connector = { origin: 'connector' as const, withdrawn: false };

describe('findingIsExpectation', () => {
  it('reads a technique expectation and a tls-pqc check as expectations', () => {
    expect(findingIsExpectation({ mitreTechniqueId: 't1' })).toBe(true);
    expect(findingIsExpectation({ mitreTechniqueId: null, misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'no_tls13' })).toBe(true);
  });

  it('reads a CVE, a weakness and an unrecognised tls-pqc line as defects', () => {
    expect(findingIsExpectation({ mitreTechniqueId: null })).toBe(false);
    expect(findingIsExpectation({ mitreTechniqueId: null, misconfigurationCheck: 'openaev-weakness', misconfigurationKind: 'openaev_weakness' })).toBe(false);
    expect(findingIsExpectation({ mitreTechniqueId: null, misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'unrecognised_line' })).toBe(false);
  });
});

describe('observationResult', () => {
  it('fails an exposed expectation and passes the other', () => {
    expect(observationResult(true, true)).toBe('fail');
    expect(observationResult(true, false)).toBe('pass');
  });

  it('gives no result to a defect', () => {
    expect(observationResult(false, true)).toBeNull();
    expect(observationResult(false, false)).toBeNull();
  });
});

describe('observationStatus', () => {
  it('keeps an expectation its source still reports open, whatever its result', () => {
    expect(observationStatus({ ...connector, expectation: true, exposed: true, reporting: true })).toBe('open');
    expect(observationStatus({ ...connector, expectation: true, exposed: false, reporting: true })).toBe('open');
  });

  it('retires an expectation its source no longer reports', () => {
    expect(observationStatus({ ...connector, expectation: true, exposed: true, reporting: false })).toBe('retired');
  });

  it('keeps an exposed defect its source still reports open', () => {
    expect(observationStatus({ ...connector, expectation: false, exposed: true, reporting: true })).toBe('open');
  });

  it('marks a defect its source no longer reports not reported', () => {
    expect(observationStatus({ ...connector, expectation: false, exposed: true, reporting: false })).toBe('not_reported');
  });

  it('marks a withdrawn push withdrawn, and a push reported fixed fixed', () => {
    expect(observationStatus({ origin: 'xtm_one', withdrawn: true, expectation: false, exposed: true, reporting: false })).toBe('withdrawn');
    expect(observationStatus({ origin: 'xtm_one', withdrawn: false, expectation: false, exposed: false, reporting: true })).toBe('fixed');
  });

  it('keeps a hand-added finding open', () => {
    expect(observationStatus({ origin: 'manual', withdrawn: false, expectation: false, exposed: true, reporting: false })).toBe('open');
  });
});
