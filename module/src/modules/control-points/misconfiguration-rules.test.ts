import { describe, expect, it } from 'vitest';
import { countedAgainstOf, countedKinds, countedKindsOfControl } from './misconfiguration-rules';

const CAPABILITIES = [
  { id: 'dit', externalId: 'DIT', name: 'Data in Transit Encryption', parentId: null },
  { id: 'dit-pqc', externalId: 'DIT-PQC', name: 'Post-Quantum Key Exchange', parentId: 'dit' },
  { id: 'pki', externalId: 'PKI', name: 'PKI', parentId: null },
];

const rule = (capabilityId: string, kind: 'no_hybrid_key_exchange' | 'legacy_protocol', enabled = true) =>
  ({ type: 'misconfiguration', enabled, capabilityId, misconfigurationCheck: 'tls-pqc' as const, misconfigurationKind: kind });

describe('countedKindsOfControl', () => {
  it('names the kinds enabled rules count against the control or its layers, each on the families its target protects', () => {
    const counted = countedKindsOfControl([rule('dit-pqc', 'no_hybrid_key_exchange'), rule('pki', 'legacy_protocol'), rule('dit', 'legacy_protocol', false)], CAPABILITIES, 'dit');
    expect(counted?.members.map((member) => member.externalId)).toEqual(['DIT', 'DIT-PQC']);
    expect(counted?.targets).toEqual([{ check: 'tls-pqc', kind: 'no_hybrid_key_exchange', capabilityId: 'dit-pqc', families: ['container_workload', 'host', 'network_device', 'web_application'] }]);
  });

  it('answers undefined for a capability the catalogue does not hold', () => {
    expect(countedKindsOfControl([], CAPABILITIES, 'nope')).toBeUndefined();
  });
});

describe('countedKinds and countedAgainstOf', () => {
  const targets = [
    { check: 'tls-pqc' as const, kind: 'legacy_protocol' as const, capabilityId: 'dit', families: ['host' as const] },
    { check: 'tls-pqc' as const, kind: 'legacy_protocol' as const, capabilityId: 'dit-pqc', families: ['web_application' as const] },
  ];

  it('names each kind once, on the families of every member counting it, or of the one member chosen', () => {
    expect(countedKinds(targets, null)).toEqual([{ check: 'tls-pqc', kind: 'legacy_protocol', families: ['host', 'web_application'] }]);
    expect(countedKinds(targets, 'dit-pqc')).toEqual([{ check: 'tls-pqc', kind: 'legacy_protocol', families: ['web_application'] }]);
  });

  it('counts a finding against the members protecting its asset\'s family alone', () => {
    expect(countedAgainstOf(targets, 'tls-pqc', 'legacy_protocol', 'host')).toEqual(['dit']);
    expect(countedAgainstOf(targets, 'tls-pqc', 'legacy_protocol', 'identity')).toEqual([]);
    expect(countedAgainstOf(targets, 'tls-pqc', 'legacy_protocol', null)).toEqual(['dit', 'dit-pqc']);
  });
});
