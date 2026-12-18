import { describe, expect, it } from 'vitest';
import { canonicalCheckHref } from './unique-check-address';

const TENANT = '/0199e2a0-0000-7000-8000-000000000001';

const at = (pathname: string, searchStr = '', hash = '') => ({ pathname, searchStr, hash });

describe('canonicalCheckHref', () => {
  it('should send a tls-pqc kind to the compliance check named by its folded name, keeping its tab and its search', () => {
    expect(canonicalCheckHref(at(`${TENANT}/findings/compliance_check/tls-pqc/no_tls13/assets`, '?state=all&operatedBy=third-party'), 'compliance_check', 'tls-pqc', 'no_tls13'))
      .toBe(`${TENANT}/findings/compliance_check/tls%201.3%20supported/assets?state=all&operatedBy=third-party`);
  });

  it('should send the former misconfiguration and expectation addresses of a tls-pqc check the same way', () => {
    expect(canonicalCheckHref(at(`${TENANT}/findings/misconfiguration/tls-pqc/ca_on_p256/overview`), 'misconfiguration', 'tls-pqc', 'ca_on_p256'))
      .toBe(`${TENANT}/findings/compliance_check/ca%20off%20p-256/overview`);
    expect(canonicalCheckHref(at(`${TENANT}/findings/expectation/tls-pqc/weak_certificate/events`), 'expectation', 'tls-pqc', 'weak_certificate'))
      .toBe(`${TENANT}/findings/compliance_check/certificate%20not%20weak/events`);
  });

  it('should keep an organization segment, the search and the hash', () => {
    expect(canonicalCheckHref(at(`${TENANT}/org-1/findings/misconfiguration/tls-pqc/no_hybrid_key_exchange`, '?detail=x', 'top'), 'misconfiguration', 'tls-pqc', 'no_hybrid_key_exchange'))
      .toBe(`${TENANT}/org-1/findings/compliance_check/hybrid%20key%20exchange?detail=x#top`);
  });

  it('should leave a misconfiguration under its own type where it is', () => {
    expect(canonicalCheckHref(at(`${TENANT}/findings/misconfiguration/reported-weakness/reported_weakness/overview`), 'misconfiguration', 'reported-weakness', 'reported_weakness')).toBeNull();
    expect(canonicalCheckHref(at(`${TENANT}/findings/misconfiguration/tls-pqc/unrecognised_line/overview`), 'misconfiguration', 'tls-pqc', 'unrecognised_line')).toBeNull();
  });

  it('should send a misconfiguration given another type back to misconfiguration', () => {
    expect(canonicalCheckHref(at(`${TENANT}/findings/compliance_check/reported-weakness/reported_weakness/events`), 'compliance_check', 'reported-weakness', 'reported_weakness'))
      .toBe(`${TENANT}/findings/misconfiguration/reported-weakness/reported_weakness/events`);
    expect(canonicalCheckHref(at(`${TENANT}/findings/compliance_check/tls-pqc/unrecognised_line/overview`), 'compliance_check', 'tls-pqc', 'unrecognised_line'))
      .toBe(`${TENANT}/findings/misconfiguration/tls-pqc/unrecognised_line/overview`);
  });

  it('should not redirect a segment that names none of the saved types, which is not found', () => {
    expect(canonicalCheckHref(at(`${TENANT}/findings/vulnerability/tls-pqc/no_tls13/overview`), 'vulnerability', 'tls-pqc', 'no_tls13')).toBeNull();
  });
});
