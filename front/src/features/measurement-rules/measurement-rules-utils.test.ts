import { describe, expect, it } from 'vitest';
import type { MeasurementRule, MeasurementRuleConditionLabels, MeasurementRuleOptions } from './measurement-rules-utils';
import { conditionSummaries, controlOfTarget, countsAgainstOptions, draftOf, hasScenarioCondition, isRuleTechniqueSelected, targetLabel, targetsFor, toggleRuleTechnique, toScenarioConditions } from './measurement-rules-utils';

const rule = (overrides: Partial<MeasurementRule> = {}): MeasurementRule => ({
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Weekly post-quantum check',
  type: 'openaev_scenario',
  capabilityId: '00000000-0000-4000-8000-000000000002',
  capabilityExternalId: 'DIT-PQC',
  enabled: true,
  isDefault: false,
  namePattern: null,
  namePatternKind: null,
  tag: null,
  injectorType: null,
  misconfigurationCheck: null,
  misconfigurationKind: null,
  matchCount: 0,
  techniques: [],
  ...overrides,
});

const labels: MeasurementRuleConditionLabels = {
  glob: (pattern) => `glob ${pattern}`,
  regex: (pattern) => `regex ${pattern}`,
  tag: (name) => `tag ${name}`,
  injector: (injectorType) => `injector ${injectorType}`,
  misconfiguration: (check, kind) => `${check} ${kind}`,
};

const target = (id: string, name: string, parentName: string | null = null, parentId: string | null = null) => ({ id, externalId: id.toUpperCase(), name, parentId, parentName });

describe('targetLabel', () => {
  it('names a layer after the control it belongs to, and a control by its own name', () => {
    expect(targetLabel(target('dit-pqc', 'Post-Quantum Key Exchange', 'Data in Transit Encryption'))).toBe('Data in Transit Encryption · Post-Quantum Key Exchange');
    expect(targetLabel(target('pki', 'PKI'))).toBe('PKI');
  });
});

describe('targetsFor', () => {
  const options: MeasurementRuleOptions = {
    targets: { openaevScenario: [target('dit-pqc', 'Post-Quantum Key Exchange', 'Data in Transit Encryption')], misconfiguration: [target('dit', 'Data in Transit Encryption'), target('pki', 'PKI')] },
    tags: [],
    injectorTypes: [],
  };

  it('offers a scenario rule only what an injector reads, and a misconfiguration rule every control', () => {
    expect(targetsFor(options, 'openaev_scenario').map((option) => option.id)).toEqual(['dit-pqc']);
    expect(targetsFor(options, 'misconfiguration').map((option) => option.id)).toEqual(['dit', 'pki']);
    expect(targetsFor(undefined, 'misconfiguration')).toEqual([]);
  });
});

describe('scenario conditions', () => {
  it('drops a blank pattern with its kind and keeps the other conditions', () => {
    expect(toScenarioConditions({ namePattern: '  ', namePatternKind: 'regex', tag: 'pqc', injectorType: null }))
      .toEqual({ namePattern: null, namePatternKind: null, tag: 'pqc', injectorType: null });
    expect(toScenarioConditions({ namePattern: ' DMZ-* ', namePatternKind: 'glob', tag: null, injectorType: 'openaev_tls_pqc' }))
      .toEqual({ namePattern: 'DMZ-*', namePatternKind: 'glob', tag: null, injectorType: 'openaev_tls_pqc' });
  });

  it('needs at least one condition', () => {
    expect(hasScenarioCondition({ namePattern: ' ', namePatternKind: 'glob', tag: null, injectorType: null })).toBe(false);
    expect(hasScenarioCondition({ namePattern: '', namePatternKind: 'glob', tag: null, injectorType: 'openaev_tls_pqc' })).toBe(true);
  });
});

describe('draftOf', () => {
  it('starts a new rule as an enabled OpenAEV scenario rule with no target', () => {
    expect(draftOf(null)).toMatchObject({ type: 'openaev_scenario', capabilityId: null, enabled: true, namePatternKind: 'glob', check: 'tls-pqc', kind: null });
  });

  it('keeps an existing misconfiguration rule\'s kind and target', () => {
    expect(draftOf(rule({ type: 'misconfiguration', misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'no_tls13', enabled: false })))
      .toMatchObject({ type: 'misconfiguration', capabilityId: '00000000-0000-4000-8000-000000000002', check: 'tls-pqc', kind: 'no_tls13', enabled: false });
  });
});

describe('the techniques of a misconfiguration rule', () => {
  it('starts the draft from the techniques the rule names', () => {
    expect(draftOf(rule({ type: 'misconfiguration', techniques: [{ techniqueExternalId: 'T1557', function: 'prevent' }] })).techniques)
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
  it('lists a scenario rule\'s conditions in the editor\'s order', () => {
    expect(conditionSummaries(rule({ namePattern: '^pqc', namePatternKind: 'regex', tag: 'tls', injectorType: 'openaev_tls_pqc' }), labels))
      .toEqual(['regex ^pqc', 'tag tls', 'injector openaev_tls_pqc']);
    expect(conditionSummaries(rule({ namePattern: 'DMZ-*', namePatternKind: 'glob' }), labels)).toEqual(['glob DMZ-*']);
  });

  it('names a misconfiguration rule by its source and kind', () => {
    expect(conditionSummaries(rule({ type: 'misconfiguration', misconfigurationCheck: 'tls-pqc', misconfigurationKind: 'legacy_protocol' }), labels))
      .toEqual(['tls-pqc legacy_protocol']);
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
