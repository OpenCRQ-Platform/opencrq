import { describe, expect, it } from 'vitest';
import { reachPercent, ruleOf, statusCounts, techniquesThrough, withStatus } from './definition-mapping-utils';

describe('the status of a mapping\'s values', () => {
  const values = [{ removed: false }, { removed: true }, { removed: false }];

  it('counts every value, the applied ones and the removed ones', () => {
    expect(statusCounts(values)).toEqual({ all: 3, applied: 2, removed: 1 });
  });

  it('keeps the values of the status chosen', () => {
    expect(withStatus(values, 'removed')).toEqual([{ removed: true }]);
    expect(withStatus(values, 'all')).toHaveLength(3);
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
