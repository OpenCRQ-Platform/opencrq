import { describe, expect, it } from 'vitest';
import { dependentCounts, withDependentCount } from './graph-dependents-utils';

describe('dependentCounts', () => {
  it('counts what depends on a node directly and through others, never the node itself in a loop', () => {
    const counts = dependentCounts(['a', 'b', 'c', 'd'], [
      { source: 'b', target: 'a' },
      { source: 'c', target: 'b' },
      { source: 'a', target: 'c' },
      { source: 'd', target: 'c' },
    ]);

    expect(counts.get('a')).toBe(3);
    expect(counts.get('d')).toBe(0);
  });

  it('counts a dependent reached by two paths once', () => {
    const counts = dependentCounts(['root'], [
      { source: 'left', target: 'root' },
      { source: 'right', target: 'root' },
      { source: 'top', target: 'left' },
      { source: 'top', target: 'right' },
    ]);

    expect(counts.get('root')).toBe(3);
  });
});

describe('withDependentCount', () => {
  it('adds the count to an object and leaves anything else as it is', () => {
    expect(withDependentCount({ id: 'x' }, 2)).toEqual({ id: 'x', dependentCount: 2 });
    expect(withDependentCount(undefined, 2)).toBeUndefined();
    expect(withDependentCount({ id: 'x' }, undefined)).toEqual({ id: 'x' });
  });
});
