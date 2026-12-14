import { describe, expect, it } from 'vitest';
import { mappingStatusOf, reachPercent, replacedSources, ruleOf, statusCounts, techniquesThrough, withStatus } from './definition-mapping-utils';

describe('the status of a mapping\'s values', () => {
  const values = [
    { removed: false, replaced: false },
    { removed: true, replaced: false },
    { removed: false, replaced: false },
    { removed: false, replaced: true },
  ];

  it('counts every value, the applied ones, the replaced ones and the removed ones', () => {
    expect(statusCounts(values)).toEqual({ all: 4, applied: 2, replaced: 1, removed: 1 });
  });

  it('keeps the values of the status chosen', () => {
    expect(withStatus(values, 'removed')).toEqual([{ removed: true, replaced: false }]);
    expect(withStatus(values, 'replaced')).toEqual([{ removed: false, replaced: true }]);
    expect(withStatus(values, 'all')).toHaveLength(4);
  });

  it('reads a value both removed and replaced as removed', () => {
    expect(mappingStatusOf({ removed: true, replaced: true })).toBe('removed');
  });
});

describe('techniquesThrough', () => {
  it('counts the applied techniques a control opens on its own definition only', () => {
    const control = { definitionId: 'd1', capabilityId: 'c1' };
    expect(techniquesThrough([
      { definitionId: 'd1', capabilityId: 'c1', removed: false },
      { definitionId: 'd1', capabilityId: 'c1', removed: true },
      { definitionId: 'd2', capabilityId: 'c1', removed: false },
      { definitionId: 'd1', capabilityId: 'c2', removed: false },
    ], control)).toBe(1);
  });
});

describe('reachPercent', () => {
  it('reads a share as a whole percent', () => {
    expect(reachPercent(0.8)).toBe(80);
  });
});

describe('ruleOf', () => {
  it('opens the first rule among the origins, and none for a value only a source asserts', () => {
    expect(ruleOf([{ kind: 'source', ruleId: null }, { kind: 'rule', ruleId: 'r1' }])).toBe('r1');
    expect(ruleOf([{ kind: 'source', ruleId: null }])).toBeNull();
  });
});

describe('replacedSources', () => {
  it('names each source of a replaced value once, and none of a value still applied', () => {
    expect(replacedSources([
      { replaced: true, origins: [{ kind: 'source', source: 'waf' }, { kind: 'rule', source: null }] },
      { replaced: true, origins: [{ kind: 'source', source: 'waf' }, { kind: 'source', source: 'tenable' }] },
      { replaced: false, origins: [{ kind: 'source', source: 'qualys' }] },
    ])).toEqual(['waf', 'tenable']);
  });
});
