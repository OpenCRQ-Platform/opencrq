import { describe, expect, it } from 'vitest';
import { checkRefInput, checkRefOf, evidenceCheckRefOf, foldCheckName, tlsPqcFoldedCheckName } from './check-ref';

describe('foldCheckName', () => {
  it('should lower-case a name, collapse its whitespace and trim it', () => {
    expect(foldCheckName('  TLS   1.3\tSupported ')).toBe('tls 1.3 supported');
  });
});

describe('tlsPqcFoldedCheckName', () => {
  it('should fold the name each tls-pqc check kind stood for', () => {
    expect(tlsPqcFoldedCheckName('no_tls13')).toBe('tls 1.3 supported');
    expect(tlsPqcFoldedCheckName('ca_on_p256')).toBe('ca off p-256');
  });

  it('should name no check for a line the connector does not recognise', () => {
    expect(tlsPqcFoldedCheckName('unrecognised_line')).toBeNull();
  });
});

describe('checkRefOf', () => {
  it('should prefer the check name when a row carries one', () => {
    expect(checkRefOf({ checkName: 'tls 1.3 supported', check: null, kind: null, detail: null })).toEqual({ checkName: 'tls 1.3 supported' });
  });

  it('should fall back to the check, kind and wording of a misconfiguration', () => {
    expect(checkRefOf({ checkName: null, check: 'reported-weakness', kind: 'reported_weakness', detail: 'TLS 1.0 enabled' }))
      .toEqual({ check: 'reported-weakness', kind: 'reported_weakness', detail: 'TLS 1.0 enabled' });
  });

  it('should name nothing for a row that is neither', () => {
    expect(checkRefOf({ checkName: null, check: null, kind: null, detail: null })).toBeNull();
  });
});

describe('evidenceCheckRefOf', () => {
  it('should read a compliance check finding by its folded name', () => {
    expect(evidenceCheckRefOf({ checkName: 'ca off p-256', misconfigurationCheck: null, misconfigurationKind: null, misconfigurationDetail: null })).toEqual({ checkName: 'ca off p-256' });
  });
});

describe('checkRefInput', () => {
  it('should send a check by its name alone', () => {
    expect(checkRefInput({ checkName: 'ca off p-256' })).toEqual({ checkName: 'ca off p-256' });
  });

  it('should send a misconfiguration by its check, kind and wording', () => {
    expect(checkRefInput({ check: 'tls-pqc', kind: 'unrecognised_line', detail: null })).toEqual({ check: 'tls-pqc', kind: 'unrecognised_line', detail: null });
  });
});
