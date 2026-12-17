import { describe, expect, it } from 'vitest';
import { controlMembersOf, countedAgainstOf, countedDefinitionTargetsOf, countedMembers, misconfigurationTargetsOf } from './misconfiguration-rules';

const CAPABILITIES = [
  { id: 'dit', externalId: 'DIT', name: 'Data in Transit Encryption', parentId: null },
  { id: 'dit-pqc', externalId: 'DIT-PQC', name: 'Post-Quantum Key Exchange', parentId: 'dit' },
  { id: 'pki', externalId: 'PKI', name: 'PKI', parentId: null },
];

describe('controlMembersOf and countedDefinitionTargetsOf', () => {
  it('reads the control and its layers, each definition deciding one of them on the families it protects', () => {
    const members = controlMembersOf(CAPABILITIES, 'dit') ?? [];
    expect(members.map((member) => member.externalId)).toEqual(['DIT', 'DIT-PQC']);
    expect(countedDefinitionTargetsOf(members, [{ definitionId: 'hybrid', capabilityId: 'dit-pqc' }, { definitionId: 'legacy', capabilityId: 'pki' }]))
      .toEqual([{ definitionId: 'hybrid', capabilityId: 'dit-pqc', families: ['container_workload', 'host', 'network_device', 'web_application'] }]);
  });

  it('answers undefined for a capability the catalogue does not hold', () => {
    expect(controlMembersOf(CAPABILITIES, 'nope')).toBeUndefined();
  });
});

describe('countedMembers and countedAgainstOf', () => {
  const targets = [
    { definitionId: 'legacy', capabilityId: 'dit', families: ['host' as const] },
    { definitionId: 'legacy', capabilityId: 'dit-pqc', families: ['web_application' as const] },
  ];

  it('lists every member, or the one member chosen', () => {
    const members = controlMembersOf(CAPABILITIES, 'dit') ?? [];
    expect(countedMembers(members, null).map((member) => member.capabilityId)).toEqual(['dit', 'dit-pqc']);
    expect(countedMembers(members, 'dit-pqc')).toEqual([{ capabilityId: 'dit-pqc' }]);
  });

  it('counts a finding against the members protecting its asset\'s family alone', () => {
    expect(countedAgainstOf(targets, 'legacy', 'host')).toEqual(['dit']);
    expect(countedAgainstOf(targets, 'legacy', 'identity')).toEqual([]);
    expect(countedAgainstOf(targets, 'legacy', null)).toEqual(['dit', 'dit-pqc']);
    expect(countedAgainstOf(targets, 'other', null)).toEqual([]);
  });
});

describe('misconfigurationTargetsOf', () => {
  const rule = (ruleId: string, ruleName: string) => ({ kind: 'rule' as const, ruleId, ruleName, ruleMode: 'add' as const, source: null });
  const source = { kind: 'source' as const, ruleId: null, ruleName: null, ruleMode: null, source: 'openaev' as const };

  it('gives each control or layer one target with every rule and source asserting it, the measured ones first', () => {
    expect(misconfigurationTargetsOf(CAPABILITIES, [
      { capabilityId: 'pki', measures: false, ...source },
      { capabilityId: 'dit', measures: false, ...rule('r1', 'Legacy') },
      { capabilityId: 'dit-pqc', measures: false, ...rule('r2', 'Hybrid') },
      { capabilityId: 'dit-pqc', measures: true, ...rule('r2', 'Hybrid') },
      { capabilityId: 'dit-pqc', measures: false, ...source },
      { capabilityId: 'gone', measures: true, ...source },
    ])).toEqual([
      {
        capability: { id: 'dit-pqc', externalId: 'DIT-PQC', name: 'Post-Quantum Key Exchange' },
        control: { id: 'dit', externalId: 'DIT', name: 'Data in Transit Encryption' },
        measured: true,
        families: ['container_workload', 'host', 'network_device', 'web_application'],
        origins: [rule('r2', 'Hybrid'), source],
      },
      { capability: { id: 'dit', externalId: 'DIT', name: 'Data in Transit Encryption' }, control: null, measured: false, families: ['container_workload', 'host', 'network_device', 'web_application'], origins: [rule('r1', 'Legacy')] },
      { capability: { id: 'pki', externalId: 'PKI', name: 'PKI' }, control: null, measured: false, families: ['host', 'identity', 'network_device'], origins: [source] },
    ]);
  });
});
