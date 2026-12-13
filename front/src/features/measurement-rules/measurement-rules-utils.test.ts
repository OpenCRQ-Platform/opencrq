import { describe, expect, it } from 'vitest';
import type { MeasurementRule } from './measurement-rules-utils';
import { conditionOfDraft, conditionSummaries, controlOfTarget, countsAgainstOptions, draftOf, findRule, hasCondition, isRuleTechniqueSelected, targetLabel, toggleRuleTechnique } from './measurement-rules-utils';

const NO_CONDITION: MeasurementRule['condition'] = { source: null, subSource: null, kind: null, code: null, name: null, testsFamily: null, testsFunction: null };

const control = (overrides: Partial<MeasurementRule['controls'][number]> = {}): MeasurementRule['controls'][number] => ({
  ruleId: '00000000-0000-4000-8000-000000000003',
  capabilityId: '00000000-0000-4000-8000-000000000002',
  capabilityExternalId: 'DIT-PQC',
  enabled: true,
  type: 'mapping',
  misconfigurationCheck: null,
  misconfigurationKind: null,
  measures: false,
  reach: null,
  techniques: [],
  ...overrides,
});

const rule = (overrides: Partial<MeasurementRule> = {}): MeasurementRule => ({
  id: '00000000-0000-4000-8000-000000000001',
  name: 'No hybrid key exchange',
  isDefault: false,
  enabled: true,
  condition: { ...NO_CONDITION, kind: 'expectation' },
  mode: 'add',
  matchCount: 0,
  controls: [control()],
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
  it('starts a new rule enabled and adding, with one control to choose and no condition', () => {
    expect(draftOf(null)).toMatchObject({ enabled: true, kind: null, code: '', mode: 'add', controls: [{ capabilityId: null, measures: false }] });
  });

  it('starts a new rule from the definition its page asked for, its identifier as an exact code', () => {
    expect(draftOf(null, { kind: 'misconfiguration', code: 'smb signing not required' }))
      .toMatchObject({ kind: 'misconfiguration', codeMatch: 'exact', code: 'smb signing not required' });
  });

  it('keeps an existing rule\'s condition, mode, controls and reach, in percent', () => {
    const existing = rule({
      condition: { ...NO_CONDITION, subSource: 'tls-pqc', code: { match: 'regex', value: '^tls' } },
      mode: 'replace',
      enabled: false,
      controls: [control({ measures: true, reach: 0.8 }), control({ capabilityId: '00000000-0000-4000-8000-000000000004' })],
    });
    expect(draftOf(existing)).toMatchObject({
      subSource: 'tls-pqc',
      codeMatch: 'regex',
      code: '^tls',
      mode: 'replace',
      enabled: false,
      controls: [
        { capabilityId: '00000000-0000-4000-8000-000000000002', measures: true, reachPercent: 80 },
        { capabilityId: '00000000-0000-4000-8000-000000000004', measures: false, reachPercent: null },
      ],
    });
  });
});

describe('the techniques of a misconfiguration rule', () => {
  it('starts the draft from the techniques the rule names', () => {
    expect(draftOf(rule({ controls: [control({ techniques: [{ techniqueExternalId: 'T1557', function: 'prevent' }] })] })).controls[0]?.techniques)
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
  it('names each condition a rule sets, an expression between slashes', () => {
    expect(conditionSummaries({ ...NO_CONDITION, kind: 'expectation', code: { match: 'exact', value: 'legacy_protocol_refused' } }, labels))
      .toEqual(['expectation', 'legacy_protocol_refused']);
    expect(conditionSummaries({ ...NO_CONDITION, source: 'openaev', subSource: 'tls-pqc', name: { match: 'regex', value: 'tls.*' } }, labels))
      .toEqual(['openaev', 'tls-pqc', '/tls.*/']);
  });
});

const BLANK_DRAFT = { source: '', subSource: '', kind: null, codeMatch: 'exact' as const, code: '', nameMatch: 'exact' as const, nameValue: '', testsFamily: null, testsFunction: null };

describe('conditionOfDraft', () => {
  it('sends a blank value as no condition, and what an expectation tests only when the type allows one', () => {
    expect(conditionOfDraft({ ...BLANK_DRAFT, kind: 'misconfiguration', code: '  ', testsFamily: 'EDR', testsFunction: 'detect' }))
      .toEqual({ ...NO_CONDITION, kind: 'misconfiguration' });
    expect(conditionOfDraft({ ...BLANK_DRAFT, source: ' openaev ', codeMatch: 'regex', code: ' ^smb ', testsFamily: 'EDR' }))
      .toEqual({ ...NO_CONDITION, source: 'openaev', code: { match: 'regex', value: '^smb' }, testsFamily: 'EDR' });
  });

  it('tells a draft with no condition from one with any', () => {
    expect(hasCondition(conditionOfDraft(BLANK_DRAFT))).toBe(false);
    expect(hasCondition(conditionOfDraft({ ...BLANK_DRAFT, subSource: 'tls-pqc' }))).toBe(true);
  });
});

describe('findRule', () => {
  it('finds a rule by its own id or by the id of one of its controls', () => {
    const rules = [rule()];
    expect(findRule(rules, '00000000-0000-4000-8000-000000000001')).toBe(rules[0]);
    expect(findRule(rules, '00000000-0000-4000-8000-000000000003')).toBe(rules[0]);
    expect(findRule(rules, '00000000-0000-4000-8000-000000000009')).toBeUndefined();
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
