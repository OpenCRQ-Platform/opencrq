import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { controlFindingName, controlFindingType, controlMembersOf } from './control-finding-rows';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

const CHECK = { cveId: null, mitreTechniqueExternalId: null, misconfigurationKind: 'no_hybrid_key_exchange' as const, misconfigurationPort: 443, misconfigurationLine: null };

describe('controlMembersOf', () => {
  it('lists the control first, then its layers', () => {
    const control = { id: 'dit', externalId: 'DIT', name: 'Data in Transit Encryption', layers: [{ id: 'pqc', externalId: 'DIT-PQC', name: 'Post-Quantum Key Exchange' }] };
    expect(controlMembersOf(control).map((member) => member.externalId)).toEqual(['DIT', 'DIT-PQC']);
  });
});

describe('controlFindingType', () => {
  it('reads a check as a configuration check, a CVE as a vulnerability and anything else as a control response', () => {
    expect(controlFindingType(CHECK)).toBe('misconfiguration');
    expect(controlFindingType({ cveId: 'CVE-2024-3400', misconfigurationKind: null })).toBe('vulnerability');
    expect(controlFindingType({ cveId: null, misconfigurationKind: null })).toBe('technique');
  });
});

describe('controlFindingName', () => {
  it('names a check with its port, and a CVE or a technique by its id', () => {
    expect(controlFindingName(CHECK)).toMatch(/\(port 443\)$/);
    expect(controlFindingName({ ...CHECK, misconfigurationKind: null, cveId: 'CVE-2024-3400' })).toBe('CVE-2024-3400');
    expect(controlFindingName({ ...CHECK, misconfigurationKind: null, mitreTechniqueExternalId: 'T1040' })).toBe('T1040');
  });
});
