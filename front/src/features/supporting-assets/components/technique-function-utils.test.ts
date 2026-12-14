import { describe, expect, it } from 'vitest';
import type { TechniqueMisconfiguration } from './technique-function-utils';
import {
  countedMisconfigurations,
  countedTests,
  misconfigurationsByTechnique,
  openingFindingCount,
  parseTechniqueFunctions,
  techniqueFunctionsParam,
  toggleTechniqueFunction,
} from './technique-function-utils';

const ALL = ['prevent', 'detect', 'renders_unusable'];

const misconfiguration = (evidenceId: string, fn: TechniqueMisconfiguration['function']): TechniqueMisconfiguration => ({
  evidenceId,
  check: 'tls-pqc',
  findingName: 'No hybrid post-quantum key exchange',
  kind: 'no_hybrid_key_exchange',
  findingKind: 'misconfiguration',
  port: 443,
  function: fn,
  sources: ['openaev'],
});

describe('parseTechniqueFunctions', () => {
  it('should keep every function when the address names none, or none it knows', () => {
    expect(parseTechniqueFunctions(undefined)).toEqual(ALL);
    expect(parseTechniqueFunctions('')).toEqual(ALL);
    expect(parseTechniqueFunctions('after_quantum')).toEqual(ALL);
  });

  it('should keep the functions named, in the menu order', () => {
    expect(parseTechniqueFunctions('detect,prevent')).toEqual(['prevent', 'detect']);
  });
});

describe('techniqueFunctionsParam', () => {
  it('should leave the address bare when every function is kept', () => {
    expect(techniqueFunctionsParam(['renders_unusable', 'prevent', 'detect'])).toBeUndefined();
    expect(techniqueFunctionsParam(['detect', 'prevent'])).toBe('prevent,detect');
  });
});

describe('toggleTechniqueFunction', () => {
  it('should uncheck a kept function and check a left one', () => {
    expect(toggleTechniqueFunction(['prevent', 'detect', 'renders_unusable'], 'renders_unusable')).toEqual(['prevent', 'detect']);
    expect(toggleTechniqueFunction(['prevent'], 'renders_unusable')).toEqual(['prevent', 'renders_unusable']);
  });

  it('should never leave the filter keeping nothing', () => {
    expect(toggleTechniqueFunction(['detect'], 'detect')).toEqual(['detect']);
  });
});

describe('countedTests', () => {
  const tests = { prevention: { held: 0, total: 1 }, detection: { held: 1, total: 1 } };

  it('should count a prevention test only while Prevent is kept, a detection test only while Detect is', () => {
    expect(countedTests(tests, ['prevent', 'detect'])).toEqual(tests);
    expect(countedTests(tests, ['prevent'])).toEqual({ prevention: tests.prevention, detection: null });
    expect(countedTests(tests, ['renders_unusable'])).toEqual({ prevention: null, detection: null });
  });
});

describe('countedMisconfigurations', () => {
  it('should keep the misconfigurations whose function the filter keeps', () => {
    const rows = [misconfiguration('a', 'prevent'), misconfiguration('b', 'renders_unusable')];
    expect(countedMisconfigurations(rows, ['prevent', 'detect']).map((row) => row.evidenceId)).toEqual(['a']);
  });
});

describe('openingFindingCount', () => {
  it('should count a finding opening the technique through two functions once', () => {
    expect(openingFindingCount([misconfiguration('a', 'prevent'), misconfiguration('a', 'renders_unusable'), misconfiguration('b', 'prevent')])).toBe(2);
  });
});

describe('misconfigurationsByTechnique', () => {
  it('should group the rows by the technique they open', () => {
    const grouped = misconfigurationsByTechnique([
      { ...misconfiguration('a', 'prevent'), mitreTechniqueId: 't1557' },
      { ...misconfiguration('b', 'renders_unusable'), mitreTechniqueId: 't1557' },
      { ...misconfiguration('b', 'renders_unusable'), mitreTechniqueId: 't1040' },
    ]);
    expect([...grouped.keys()]).toEqual(['t1557', 't1040']);
    expect(grouped.get('t1557')?.map((row) => row.evidenceId)).toEqual(['a', 'b']);
  });
});
