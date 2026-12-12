import { describe, expect, it } from 'vitest';
import type { MeasurementRule } from './measurement-rules-utils';
import { conditionSummaries, controlOfTarget, countsAgainstOptions, draftOf, isRuleTechniqueSelected, targetLabel, toggleRuleTechnique } from './measurement-rules-utils';

const rule = (overrides: Partial<MeasurementRule> = {}): MeasurementRule => ({
  id: '00000000-0000-4000-8000-000000000001',
  name: 'No hybrid key exchange',
  type: 'misconfiguration',
  capabilityId: '00000000-0000-4000-8000-000000000002',
  capabilityExternalId: 'DIT-PQC',
  enabled: true,
  isDefault: false,
  misconfigurationCheck: null,
  misconfigurationKind: null,
  matchCount: 0,
  techniques: [],
  ...overrides,
});

const label = (check: string, kind: string) => `${check} ${kind}`;

const target = (id: string, name: string, parentName: string | null = null, parentId: string | null = null) => ({ id, externalId: id.toUpperCase(), name, parentId, parentName });

describe('targetLabel', () => {
  it('names a layer after the control it belongs to, and a control by its own name', () => {
    expect(targetLabel(target('dit-pqc', 'Post-Quantum Key Exchange', 'Data in Transit Encryption'))).toBe('Data in Transit Encryption · Post-Quantum Key Exchange');
    expect(targetLabel(target('pki', 'PKI'))).toBe('PKI');
  });
});

describe('draftOf', () => {
  it('starts a new rule enabled, with no target and no kind', () => {
    expect(draftOf(null)).toMatchObject({ capabilityId: null, enabled: true, check: 'tls-pqc', kind: null });
  });

  it('keeps an existing rule\'s kind and target', () => {
    expect(draftOf(rule({ misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'no_tls13', enabled: false })))
      .toMatchObject({ capabilityId: '00000000-0000-4000-8000-000000000002', check: 'tls-pqc', kind: 'no_tls13', enabled: false });
  });
});

describe('the techniques of a misconfiguration rule', () => {
  it('starts the draft from the techniques the rule names', () => {
    expect(draftOf(rule({ techniques: [{ techniqueExternalId: 'T1557', function: 'prevent' }] })).techniques)
      .toEqual([{ techniqueExternalId: 'T1557', function: 'prevent' }]);
  });

  it('tells a technique by its function too: the same technique through another function is another pair', () => {
    const selected = [{ techniqueExternalId: 'T1557', function: 'prevent' as const }];
    expect(isRuleTechniqueSelected(selected, { techniqueExternalId: 'T1557', function: 'renders_unusable' })).toBe(false);
    expect(toggleRuleTechnique(selected, { techniqueExternalId: 'T1557', function: 'renders_unusable' })).toHaveLength(2);
    expect(toggleRuleTechnique(selected, { techniqueExternalId: 'T1557', function: 'prevent' })).toEqual([]);
  });
});

describe('conditionSummaries', () => {
  it('names a rule by its source and kind', () => {
    expect(conditionSummaries(rule({ misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'legacy_protocol' }), label)).toEqual(['tls-pqc legacy_protocol']);
  });
});

describe('controlOfTarget and countsAgainstOptions', () => {
  const targets = [
    target('dit', 'Data in Transit Encryption'),
    target('dit-pqc', 'Post-Quantum Key Exchange', 'Data in Transit Encryption', 'dit'),
    target('pki', 'PKI'),
  ];

  it('reads a rule on a layer as counting against its control', () => {
    expect(controlOfTarget('dit-pqc', targets)).toBe('dit');
    expect(controlOfTarget('pki', targets)).toBe('pki');
  });

  it('offers each control the rules count against once', () => {
    expect(countsAgainstOptions([{ capabilityId: 'dit-pqc' }, { capabilityId: 'dit' }], targets)).toEqual([{ value: 'dit', label: 'DIT Data in Transit Encryption' }]);
  });
});
