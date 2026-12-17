import { describe, expect, it } from 'vitest';
import { findingKindOf } from './finding-kind';

const NONE = { cveId: null, mitreTechniqueId: null, misconfigurationCheck: null, misconfigurationKind: null };

describe('findingKindOf', () => {
  it('should read a CVE as a vulnerability, a technique test or a cell as an attack, a tls-pqc check or a check name as a compliance check, and an unrecognised line or a weakness as a misconfiguration', () => {
    expect(findingKindOf({ ...NONE, cveId: 'c1' })).toBe('vulnerability');
    expect(findingKindOf({ ...NONE, mitreTechniqueId: 't1' })).toBe('attack_simulation');
    expect(findingKindOf({ ...NONE, attackCapabilityId: 'edr' })).toBe('attack_simulation');
    expect(findingKindOf({ ...NONE, misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'no_tls13' })).toBe('compliance_check');
    expect(findingKindOf({ ...NONE, checkName: 'tls 1.3 supported' })).toBe('compliance_check');
    expect(findingKindOf({ ...NONE, misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'unrecognised_line' })).toBe('misconfiguration');
    expect(findingKindOf({ ...NONE, misconfigurationCheck: 'xtm-one-weakness', misconfigurationKind: 'xtm_one_weakness' })).toBe('misconfiguration');
  });
});
