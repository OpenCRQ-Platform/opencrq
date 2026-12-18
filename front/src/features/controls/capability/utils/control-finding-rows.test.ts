import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { controlFindingName, controlMembersOf, controlUniqueFindingName } from './control-finding-rows';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

const CHECK = { cveId: null, mitreTechniqueExternalId: null, misconfigurationKind: 'unrecognised_line' as const, misconfigurationDetail: null, misconfigurationLine: null, checkTitle: null };

describe('controlMembersOf', () => {
  it('lists the control first, then its layers', () => {
    const control = { id: 'dit', externalId: 'DIT', name: 'Data in Transit Encryption', layers: [{ id: 'pqc', externalId: 'DIT-PQC', name: 'Post-Quantum Key Exchange' }] };
    expect(controlMembersOf(control).map((member) => member.externalId)).toEqual(['DIT', 'DIT-PQC']);
  });
});

const NONE = { cveId: null, mitreTechniqueExternalId: null, mitreTechniqueName: null, checkTitle: null };

describe('controlUniqueFindingName', () => {
  it('names a weakness by its own words, and a check by its name', () => {
    expect(controlUniqueFindingName({ ...NONE, kind: 'reported_weakness', detail: 'TLS 1.0 enabled' })).toBe('TLS 1.0 enabled');
    expect(controlUniqueFindingName({ ...NONE, kind: null, detail: null, checkTitle: 'Hybrid key exchange' })).toBe('Hybrid key exchange');
  });

  it('names a vulnerability by its CVE and an expectation by its technique', () => {
    expect(controlUniqueFindingName({ ...NONE, kind: null, detail: null, cveId: 'CVE-2024-3400' })).toBe('CVE-2024-3400');
    expect(controlUniqueFindingName({ ...NONE, kind: null, detail: null, mitreTechniqueExternalId: 'T1040', mitreTechniqueName: 'Network Sniffing' })).toBe('T1040 Network Sniffing');
  });
});

describe('controlFindingName', () => {
  it('names a check by its definition or its kind, and a CVE or a technique by its id', () => {
    expect(controlFindingName(CHECK)).toBe('Unrecognised line');
    expect(controlFindingName({ ...CHECK, misconfigurationKind: null, checkTitle: 'TLS 1.3 supported' })).toBe('TLS 1.3 supported');
    expect(controlFindingName({ ...CHECK, misconfigurationKind: null, cveId: 'CVE-2024-3400' })).toBe('CVE-2024-3400');
    expect(controlFindingName({ ...CHECK, misconfigurationKind: null, mitreTechniqueExternalId: 'T1040' })).toBe('T1040');
  });
});
