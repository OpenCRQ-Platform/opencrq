import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { checkDisplayName, checkRefFindingType, checkRefFlawKind } from './misconfiguration-vocabulary';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

describe('checkDisplayName', () => {
  it('should name a compliance check by its definition when its kind is null', () => {
    expect(checkDisplayName({ checkTitle: 'TLS 1.3 supported', kind: null, detail: null })).toBe('TLS 1.3 supported');
  });

  it('should name a misconfiguration by its wording, else by its kind', () => {
    expect(checkDisplayName({ checkTitle: null, kind: 'reported_weakness', detail: 'TLS 1.0 enabled' })).toBe('TLS 1.0 enabled');
    expect(checkDisplayName({ checkTitle: null, kind: 'unrecognised_line', detail: null })).toBe('Unrecognised line');
  });
});

describe('check reference vocabulary', () => {
  it('should file a check named by its name as a compliance check, which can pass', () => {
    expect(checkRefFindingType({ checkName: 'tls 1.3 supported' })).toBe('compliance_check');
    expect(checkRefFlawKind({ checkName: 'tls 1.3 supported' })).toBe('technique');
  });

  it('should file any other reference as a misconfiguration', () => {
    const ref = { check: 'tls-pqc', kind: 'unrecognised_line', detail: null } as const;
    expect(checkRefFindingType(ref)).toBe('misconfiguration');
    expect(checkRefFlawKind(ref)).toBe('cve');
  });
});
