import { describe, expect, it } from 'vitest';
import type { MeasurementRule } from './measurement-rules-utils';
import {
  conditionKeysOf,
  conditionOfDraft,
  conditionPatternRefusal,
  controlOfTarget,
  countsAgainstOptions,
  draftOf,
  filterRules,
  findRule,
  hasCondition,
  heldConditionColumns,
  isRuleTechniqueSelected,
  patternRefusalOf,
  prefillOfDefinition,
  ruleSourceValue,
  sourceOptionsOf,
  sourceSlugOf,
  subSourceOptionsOf,
  targetLabel,
  targetsExpectations,
  textConditionDisplay,
  toggleRuleTechnique,
  uniqueFindingAddressOf,
} from './measurement-rules-utils';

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
  enabled: true,
  condition: { ...NO_CONDITION, kind: 'attack_simulation' },
  mode: 'add',
  matchCount: 0,
  controls: [control()],
  ...overrides,
});

const target = (id: string, name: string, parentName: string | null = null, parentId: string | null = null) => ({ id, externalId: id.toUpperCase(), name, parentId, parentName });

describe('targetLabel', () => {
  it('names a layer after the control it belongs to, and a control by its own name', () => {
    expect(targetLabel(target('dit-pqc', 'Post-Quantum Key Exchange', 'Data in Transit Encryption'))).toBe('Data in Transit Encryption · Post-Quantum Key Exchange');
    expect(targetLabel(target('pki', 'PKI'))).toBe('PKI');
  });
});

describe('draftOf', () => {
  it('starts a new rule enabled and adding, with no condition and no control', () => {
    expect(draftOf(null)).toMatchObject({ enabled: true, conditions: [], kind: null, code: '', mode: 'add', controls: [] });
  });

  it('starts a rule asked for from a unique finding on its type and its exact code, named after the finding', () => {
    expect(draftOf(null, prefillOfDefinition({ kind: 'vulnerability', code: 'CVE-2024-3094', name: 'XZ Utils backdoor' })))
      .toMatchObject({ name: 'XZ Utils backdoor', conditions: ['kind', 'code'], kind: 'vulnerability', codeMatch: 'exact', code: 'CVE-2024-3094', source: null, subSource: null });
  });

  it('starts it on the exact finding name when the finding has no code', () => {
    expect(draftOf(null, { kind: 'misconfiguration', code: null, name: 'SMB signing not required' }))
      .toMatchObject({ name: 'SMB signing not required', conditions: ['kind', 'name'], nameMatch: 'exact', nameValue: 'SMB signing not required', code: '' });
  });

  it('keeps an existing rule\'s condition rows, mode, controls and reach, in percent, and ignores a prefill', () => {
    const existing = rule({
      condition: { ...NO_CONDITION, subSource: 'tls-pqc', code: { match: 'regex', value: '^tls' } },
      mode: 'replace',
      enabled: false,
      controls: [control({ measures: true, reach: 0.8 }), control({ capabilityId: '00000000-0000-4000-8000-000000000004' })],
    });
    expect(draftOf(existing, { kind: 'vulnerability', code: 'CVE-1', name: 'x' })).toMatchObject({
      conditions: ['subSource', 'code'],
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

describe('conditionKeysOf', () => {
  it('lists the rows a rule holds in the order they are offered, the family or the function as one row', () => {
    expect(conditionKeysOf({ ...NO_CONDITION, testsFunction: 'detect', source: 'openaev', kind: 'attack_simulation' })).toEqual(['source', 'kind', 'tests']);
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

const BLANK_DRAFT = {
  conditions: [] as Array<'source' | 'subSource' | 'kind' | 'code' | 'name' | 'tests'>,
  source: null,
  subSource: null,
  kind: null,
  codeMatch: 'exact' as const,
  code: '',
  nameMatch: 'exact' as const,
  nameValue: '',
  testsFamily: null,
  testsFunction: null,
};

describe('conditionOfDraft', () => {
  it('sends a blank value, or a value whose row was removed, as no condition', () => {
    expect(conditionOfDraft({ ...BLANK_DRAFT, conditions: ['kind', 'code'], kind: 'misconfiguration', code: '  ', source: 'openaev' }))
      .toEqual({ ...NO_CONDITION, kind: 'misconfiguration' });
  });

  it('trims what it sends and keeps the match of a code', () => {
    expect(conditionOfDraft({ ...BLANK_DRAFT, conditions: ['source', 'code'], source: ' openaev ', codeMatch: 'regex', code: ' ^smb ' }))
      .toEqual({ ...NO_CONDITION, source: 'openaev', code: { match: 'regex', value: '^smb' } });
  });

  it('sets the type to expectation when the rule names what it tests', () => {
    expect(conditionOfDraft({ ...BLANK_DRAFT, conditions: ['kind', 'tests'], kind: 'vulnerability', testsFamily: 'EDR' }))
      .toEqual({ ...NO_CONDITION, kind: 'attack_simulation', testsFamily: 'EDR' });
  });

  it('tells a draft with no condition from one with any', () => {
    expect(hasCondition(conditionOfDraft(BLANK_DRAFT))).toBe(false);
    expect(hasCondition(conditionOfDraft({ ...BLANK_DRAFT, conditions: ['subSource'], subSource: 'tls-pqc' }))).toBe(true);
  });
});

describe('targetsExpectations', () => {
  it('reads a rule on expectations from its type or from what it tests', () => {
    expect(targetsExpectations({ ...NO_CONDITION, kind: 'attack_simulation' })).toBe(true);
    expect(targetsExpectations({ ...NO_CONDITION, testsFunction: 'prevent' })).toBe(true);
    expect(targetsExpectations({ ...NO_CONDITION, kind: 'vulnerability' })).toBe(false);
  });
});

describe('the patterns a preview refuses before asking', () => {
  it('refuses a pattern too long, and a regular expression referring back to a group', () => {
    expect(patternRefusalOf({ match: 'exact', value: 'a'.repeat(201) })).toBe('too-long');
    expect(patternRefusalOf({ match: 'regex', value: '(a)\\1' })).toBe('backreference');
    expect(patternRefusalOf({ match: 'exact', value: '(a)\\1' })).toBeNull();
    expect(patternRefusalOf(null)).toBeNull();
  });

  it('names the first refused pattern of a condition, and whether it is a regular expression', () => {
    expect(conditionPatternRefusal({ ...NO_CONDITION, code: { match: 'exact', value: 'ok' }, name: { match: 'regex', value: '(x)\\1' } }))
      .toEqual({ refusal: 'backreference', regex: true });
    expect(conditionPatternRefusal({ ...NO_CONDITION, code: { match: 'exact', value: 'ok' } })).toBeNull();
  });
});

describe('textConditionDisplay', () => {
  it('reads a regular expression between slashes and an exact value plain', () => {
    expect(textConditionDisplay({ match: 'regex', value: '^tls' })).toBe('/^tls/');
    expect(textConditionDisplay({ match: 'exact', value: 'CVE-2024-3094' })).toBe('CVE-2024-3094');
  });
});

describe('heldConditionColumns', () => {
  it('keeps only the condition columns one rule of the card holds', () => {
    expect(heldConditionColumns([
      rule({ condition: { ...NO_CONDITION, kind: 'attack_simulation' } }),
      rule({ condition: { ...NO_CONDITION, source: 'openaev', code: { match: 'exact', value: 'x' } } }),
    ])).toEqual(['source', 'kind', 'code']);
    expect(heldConditionColumns([])).toEqual([]);
  });
});

describe('the sources a rule may name', () => {
  const sources = {
    reported: [
      { source: 'openaev', subSource: 'tls-pqc' },
      { source: 'openaev', subSource: null },
      { source: 'tenable', subSource: 'web' },
      { source: 'unknown', subSource: null },
    ],
    registered: ['acme_scanner', 'tenable'],
  };

  it('offers each reported or registered source once, never a deleted connector', () => {
    expect(sourceOptionsOf(sources)).toEqual(['acme_scanner', 'openaev', 'tenable']);
    expect(sourceOptionsOf(undefined)).toEqual([]);
  });

  it('offers the sub-sources of the source chosen, or of every source', () => {
    expect(subSourceOptionsOf(sources, 'openaev')).toEqual(['tls-pqc']);
    expect(subSourceOptionsOf(sources, null)).toEqual(['tls-pqc', 'web']);
  });

  it('draws a person for a manual source and the product mark for XTM One', () => {
    expect(sourceSlugOf('manual')).toEqual([]);
    expect(sourceSlugOf('xtm_one')).toEqual(['xtmone']);
    expect(sourceSlugOf('tenable')).toEqual(['tenable']);
  });

  it('reads a rule naming no source as any source', () => {
    expect(ruleSourceValue(rule())).toBe('any');
    expect(ruleSourceValue(rule({ condition: { ...NO_CONDITION, source: 'openaev' } }))).toBe('openaev');
  });
});

describe('uniqueFindingAddressOf', () => {
  const row = {
    id: '00000000-0000-4000-8000-000000000010',
    name: 'Finding',
    kind: 'vulnerability' as const,
    identifier: 'finding',
    code: null,
    check: null,
    misconfigurationKind: null,
    detail: null,
    checkName: null,
    testsTechniques: null,
    testsFunction: null,
    sources: [],
    subSources: [],
    assets: 1,
  };

  it('opens a vulnerability by its CVE, and nothing for a code that is not one', () => {
    expect(uniqueFindingAddressOf({ ...row, code: 'CVE-2024-3094' })).toEqual({ type: 'cve', cveId: 'CVE-2024-3094' });
    expect(uniqueFindingAddressOf({ ...row, code: 'QID-1' })).toBeNull();
  });

  it('opens a compliance check by its name, and a misconfiguration by its check and kind', () => {
    expect(uniqueFindingAddressOf({ ...row, kind: 'compliance_check', checkName: 'tls 1.3 supported' })).toEqual({ type: 'check', checkRef: { checkName: 'tls 1.3 supported' } });
    expect(uniqueFindingAddressOf({ ...row, kind: 'misconfiguration', check: 'reported-weakness', misconfigurationKind: 'reported_weakness', detail: 'TLS 1.0 enabled' }))
      .toEqual({ type: 'check', checkRef: { check: 'reported-weakness', kind: 'reported_weakness', detail: 'TLS 1.0 enabled' } });
  });

  it('opens an attack simulation by the technique and the function it tests', () => {
    expect(uniqueFindingAddressOf({ ...row, kind: 'attack_simulation', testsTechniques: ['T1557'], testsFunction: 'prevent' }))
      .toEqual({ type: 'technique', externalId: 'T1557', expectationType: 'prevention' });
    expect(uniqueFindingAddressOf({ ...row, kind: 'attack_simulation', testsTechniques: ['T1557'], testsFunction: 'detect' }))
      .toEqual({ type: 'technique', externalId: 'T1557', expectationType: 'detection' });
  });
});

describe('filterRules', () => {
  const rules = [
    rule({ id: 'a', name: 'Défense TLS', condition: { ...NO_CONDITION, source: 'openaev', kind: 'attack_simulation' }, mode: 'replace' }),
    rule({ id: 'b', name: 'SMB', condition: { ...NO_CONDITION, kind: 'misconfiguration' }, enabled: false, controls: [control({ capabilityId: 'pki', capabilityExternalId: 'PKI-01' })] }),
  ];
  const targets = [{ id: 'pki', parentId: null }];

  it('narrows on each filter set and lets every rule through an unset one', () => {
    expect(filterRules(rules, {}, targets).map((one) => one.id)).toEqual(['a', 'b']);
    expect(filterRules(rules, { source: 'any' }, targets).map((one) => one.id)).toEqual(['b']);
    expect(filterRules(rules, { type: 'attack_simulation', mode: 'replace' }, targets).map((one) => one.id)).toEqual(['a']);
    expect(filterRules(rules, { status: 'disabled' }, targets).map((one) => one.id)).toEqual(['b']);
    expect(filterRules(rules, { countsAgainst: 'pki' }, targets).map((one) => one.id)).toEqual(['b']);
  });

  it('searches the name without accents, and the controls\' ids', () => {
    expect(filterRules(rules, { search: 'defense' }, targets).map((one) => one.id)).toEqual(['a']);
    expect(filterRules(rules, { search: 'pki-0' }, targets).map((one) => one.id)).toEqual(['b']);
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
