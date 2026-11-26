import { describe, expect, it } from 'vitest';
import { DEFAULT_FOCUS_HOPS, focusHopsSchema, focusReach, hopsDepth, hopsFromDepth, hopsReach } from './column-graph-focus-hops-utils';

const chain = ['a', 'b', 'c', 'd', 'e'];
const links = [
  { source: 'a', target: 'b' },
  { source: 'c', target: 'b' },
  { source: 'c', target: 'd' },
  { source: 'd', target: 'e' },
];

describe('focusReach', () => {
  it('keeps the centre and what lies within the given links, the links read both ways', () => {
    expect([...focusReach(chain, links, ['a'], 1).within]).toEqual(['a', 'b']);
    expect([...focusReach(chain, links, ['a'], 2).within]).toEqual(['a', 'b', 'c']);
    expect([...focusReach(chain, links, ['a'], 3).within]).toEqual(['a', 'b', 'c', 'd']);
  });

  it('counts the nodes it leaves out', () => {
    expect(focusReach(chain, links, ['a'], 1).beyond).toBe(3);
    expect(focusReach(chain, links, ['a'], 3).beyond).toBe(1);
  });

  it('measures from the nearest of several centres', () => {
    const { within, beyond } = focusReach(chain, links, ['a', 'e'], 1);
    expect([...within].sort()).toEqual(['a', 'b', 'd', 'e']);
    expect(beyond).toBe(1);
  });

  it('leaves out a node no link reaches', () => {
    const { within, beyond } = focusReach([...chain, 'alone'], links, ['a'], 3);
    expect(within.has('alone')).toBe(false);
    expect(beyond).toBe(2);
  });

  it('keeps every node, the unreachable ones too, for all', () => {
    const { within, beyond } = focusReach([...chain, 'alone'], links, ['a'], 'all');
    expect(within.size).toBe(6);
    expect(beyond).toBe(0);
  });

  it('does not count a node that is only a stop on the way', () => {
    const grouped = [
      { source: 'req', target: 'group' },
      { source: 'group', target: 'asset' },
      { source: 'asset', target: 'provider' },
    ];
    const ids = ['req', 'group', 'asset', 'provider'];
    const stop = (id: string): boolean => id === 'group';
    expect([...focusReach(ids, grouped, ['req'], 1, stop).within].sort()).toEqual(['asset', 'group', 'req']);
    expect([...focusReach(ids, grouped, ['req'], 2, stop).within].sort()).toEqual(['asset', 'group', 'provider', 'req']);
    expect([...focusReach(ids, grouped, ['req'], 1).within].sort()).toEqual(['group', 'req']);
  });

  it('ignores a centre that is not drawn', () => {
    expect(focusReach(chain, links, ['gone'], 2)).toEqual({ within: new Set(), beyond: 5 });
  });
});

describe('hops choices', () => {
  it('reads the reach and the depth of a choice', () => {
    expect(hopsReach(2)).toBe(2);
    expect(hopsReach('all')).toBe(Number.POSITIVE_INFINITY);
    expect(hopsDepth(3, 6)).toBe(3);
    expect(hopsDepth('all', 6)).toBe(6);
  });

  it('maps a depth back to the nearest choice, all above three', () => {
    expect([1, 2, 3, 4, 6].map(hopsFromDepth)).toEqual([1, 2, 3, 'all', 'all']);
  });

  it('parses the address and falls back to the default for anything else', () => {
    const schema = focusHopsSchema();
    expect(schema.parse(1)).toBe(1);
    expect(schema.parse('all')).toBe('all');
    expect(schema.parse(7)).toBe(DEFAULT_FOCUS_HOPS);
    expect(schema.parse(undefined)).toBe(DEFAULT_FOCUS_HOPS);
    expect(focusHopsSchema(1).parse('nope')).toBe(1);
  });
});
