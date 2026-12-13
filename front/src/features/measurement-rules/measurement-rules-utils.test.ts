import { describe, expect, it } from 'vitest';
import type { MeasurementRule } from './measurement-rules-utils';
import { conditionOfDraft, conditionSummaries, controlOfTarget, countsAgainstOptions, draftOf, isRuleTechniqueSelected, targetLabel, toggleRuleTechnique } from './measurement-rules-utils';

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
  definitionKind: 'expectation',
  namespace: 'tls-pqc',
  codePattern: null,
  testsFamily: null,
  testsFunction: null,
  measures: false,
  reach: null,
  matchCount: 0,
  techniques: [],
  ...overrides,
});

const labels = { kind: (kind: string) => kind, testsFunction: (fn: string) => fn };

const target = (id: string, name: string, parentName: string | null = null, parentId: string | null = null) => ({ id, externalId: id.toUpperCase(), name, parentId, parentName });

describe('targetLabel', () => {
  it('names a layer after the control it belongs to, and a control by its own name', () => {
    expect(targetLabel(target('dit-pqc', 'Post-Quantum Key Exchange', 'Data in Transit Encryption'))).toBe('Data in Transit Encryption · Post-Quantum Key Exchange');
    expect(targetLabel(target('pki', 'PKI'))).toBe('PKI');
  });
});

describe('draftOf', () => {
  it('starts a new rule enabled, with no target and no identifier', () => {
    expect(draftOf(null)).toMatchObject({ capabilityId: null, enabled: true, kind: 'expectation', namespace: 'tls-pqc', codePattern: '' });
  });

  it('starts a new rule from the definition its page asked for', () => {
    expect(draftOf(null, { kind: 'misconfiguration', namespace: 'openaev', codePattern: 'smb signing not required' }))
      .toMatchObject({ kind: 'misconfiguration', namespace: 'openaev', codePattern: 'smb signing not required' });
  });

  it('keeps an existing rule\'s condition, target and reach, in percent', () => {
    expect(draftOf(rule({ codePattern: 'tls13_supported', measures: true, reach: 0.8, enabled: false })))
      .toMatchObject({ capabilityId: '00000000-0000-4000-8000-000000000002', codePattern: 'tls13_supported', measures: true, reachPercent: 80, enabled: false });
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
  it('names a rule by its namespace and kind, then each condition it sets', () => {
    expect(conditionSummaries(rule({ codePattern: 'legacy_protocol_refused' }), labels)).toEqual(['tls-pqc · expectation', 'legacy_protocol_refused']);
    expect(conditionSummaries(rule({ namespace: 'openaev', testsFamily: 'EDR', testsFunction: 'detect' }), labels)).toEqual(['openaev · expectation', 'EDR', 'detect']);
  });
});

describe('conditionOfDraft', () => {
  it('sends an empty pattern as none, and what an expectation tests only on an expectation', () => {
    expect(conditionOfDraft({ kind: 'misconfiguration', namespace: 'xtm-one', codePattern: '  ', testsFamily: 'EDR', testsFunction: 'detect' }))
      .toEqual({ kind: 'misconfiguration', namespace: 'xtm-one', codePattern: null, testsFamily: null, testsFunction: null });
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
