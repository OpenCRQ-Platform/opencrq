import { describe, expect, it } from 'vitest';
import { findingKindOf } from './finding-kind';

const NONE = { cveId: null, mitreTechniqueId: null, misconfigurationCheck: null, misconfigurationKind: null };

describe('findingKindOf', () => {
  it('should read a CVE as a vulnerability, a technique test and a tls-pqc check as expectations, and an unrecognised line or a weakness as a misconfiguration', () => {
    expect(findingKindOf({ ...NONE, cveId: 'c1' })).toBe('vulnerability');
    expect(findingKindOf({ ...NONE, mitreTechniqueId: 't1' })).toBe('expectation');
    expect(findingKindOf({ ...NONE, misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'no_tls13' })).toBe('expectation');
    expect(findingKindOf({ ...NONE, misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'unrecognised_line' })).toBe('misconfiguration');
    expect(findingKindOf({ ...NONE, misconfigurationCheck: 'xtm-one-weakness', misconfigurationKind: 'xtm_one_weakness' })).toBe('misconfiguration');
  });
});
