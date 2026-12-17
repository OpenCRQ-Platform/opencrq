import { describe, expect, it } from 'vitest';
import { canonicalCheckTypeHref } from './unique-check-address';

const TENANT = '/0199e2a0-0000-7000-8000-000000000001';

const at = (pathname: string, searchStr = '', hash = '') => ({ pathname, searchStr, hash });

describe('canonicalCheckTypeHref', () => {
  it('should send a tls-pqc check from the misconfiguration address to the compliance check one, keeping its tab and its search', () => {
    expect(canonicalCheckTypeHref(at(`${TENANT}/findings/misconfiguration/tls-pqc/no_tls13/assets`, '?state=all&operatedBy=third-party'), 'misconfiguration', 'tls-pqc', 'no_tls13'))
      .toBe(`${TENANT}/findings/compliance_check/tls-pqc/no_tls13/assets?state=all&operatedBy=third-party`);
  });

  it('should send the former expectation address of a tls-pqc check to the compliance check one', () => {
    expect(canonicalCheckTypeHref(at(`${TENANT}/findings/expectation/tls-pqc/no_tls13/overview`, '?detail=x'), 'expectation', 'tls-pqc', 'no_tls13'))
      .toBe(`${TENANT}/findings/compliance_check/tls-pqc/no_tls13/overview?detail=x`);
  });

  it('should keep an organization segment and the hash', () => {
    expect(canonicalCheckTypeHref(at(`${TENANT}/org-1/findings/misconfiguration/tls-pqc/ca_on_p256`, '?detail=x', 'top'), 'misconfiguration', 'tls-pqc', 'ca_on_p256'))
      .toBe(`${TENANT}/org-1/findings/compliance_check/tls-pqc/ca_on_p256?detail=x#top`);
  });

  it('should leave a check already under its own type where it is', () => {
    expect(canonicalCheckTypeHref(at(`${TENANT}/findings/compliance_check/tls-pqc/no_tls13/overview`), 'compliance_check', 'tls-pqc', 'no_tls13')).toBeNull();
    expect(canonicalCheckTypeHref(at(`${TENANT}/findings/misconfiguration/openaev-weakness/openaev_weakness/overview`), 'misconfiguration', 'openaev-weakness', 'openaev_weakness')).toBeNull();
  });

  it('should keep a line the tls-pqc connector does not recognise under misconfiguration, as the backend files it', () => {
    expect(canonicalCheckTypeHref(at(`${TENANT}/findings/misconfiguration/tls-pqc/unrecognised_line/overview`), 'misconfiguration', 'tls-pqc', 'unrecognised_line')).toBeNull();
    expect(canonicalCheckTypeHref(at(`${TENANT}/findings/compliance_check/tls-pqc/unrecognised_line/overview`), 'compliance_check', 'tls-pqc', 'unrecognised_line'))
      .toBe(`${TENANT}/findings/misconfiguration/tls-pqc/unrecognised_line/overview`);
  });

  it('should send a weakness given the compliance check address back to misconfiguration', () => {
    expect(canonicalCheckTypeHref(at(`${TENANT}/findings/compliance_check/xtm-one-weakness/xtm_one_weakness/events`), 'compliance_check', 'xtm-one-weakness', 'xtm_one_weakness'))
      .toBe(`${TENANT}/findings/misconfiguration/xtm-one-weakness/xtm_one_weakness/events`);
  });

  it('should not redirect a segment that names neither type, which is not found', () => {
    expect(canonicalCheckTypeHref(at(`${TENANT}/findings/vulnerability/tls-pqc/no_tls13/overview`), 'vulnerability', 'tls-pqc', 'no_tls13')).toBeNull();
  });
});
