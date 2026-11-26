import { describe, expect, it } from 'vitest';
import { legendTouchedIds, legendTypeCount } from './column-graph-legend-gesture-utils';

interface TestNode {
  id: string,
  types: ReadonlyArray<string>,
  weight?: number,
}

const nodes: ReadonlyArray<TestNode> = [
  { id: 'a', types: ['process'] },
  { id: 'b', types: ['process'] },
  { id: 'c', types: ['process', 'broken'] },
  { id: 'd', types: ['host'] },
  { id: 'e', types: ['host'] },
];
const typesOf = (node: TestNode): ReadonlyArray<string> => node.types;
const sorted = (ids: ReadonlySet<string>): Array<string> => [...ids].sort();

describe('legendTouchedIds', () => {
  it('touches every node of the type when nothing is centred', () => {
    expect(sorted(legendTouchedIds(nodes, typesOf, new Set(['process']), new Set()))).toEqual(['a', 'b', 'c']);
  });

  it('fades, groups or hides every node of the type but the one centre', () => {
    expect(sorted(legendTouchedIds(nodes, typesOf, new Set(['process']), new Set(['a'])))).toEqual(['b', 'c']);
  });

  it('spares several centres of the type', () => {
    expect(sorted(legendTouchedIds(nodes, typesOf, new Set(['process']), new Set(['a', 'c'])))).toEqual(['b']);
  });

  it('touches nothing when every node of the type is a centre', () => {
    expect(sorted(legendTouchedIds(nodes, typesOf, new Set(['host']), new Set(['d', 'e'])))).toEqual([]);
  });

  it('leaves a centre of another type alone', () => {
    expect(sorted(legendTouchedIds(nodes, typesOf, new Set(['host']), new Set(['a'])))).toEqual(['d', 'e']);
  });

  it('reads a node under each of its types, and unions the types given', () => {
    expect(sorted(legendTouchedIds(nodes, typesOf, new Set(['broken']), new Set()))).toEqual(['c']);
    expect(sorted(legendTouchedIds(nodes, typesOf, new Set(['broken', 'host']), new Set(['e'])))).toEqual(['c', 'd']);
  });

  it('touches nothing for no type', () => {
    expect(legendTouchedIds(nodes, typesOf, new Set(), new Set(['a'])).size).toBe(0);
  });
});

describe('legendTypeCount', () => {
  it('counts every node of the type when nothing is centred', () => {
    expect(legendTypeCount(nodes, typesOf, 'process', new Set())).toBe(3);
  });

  it('leaves the centres out of the count', () => {
    expect(legendTypeCount(nodes, typesOf, 'process', new Set(['a']))).toBe(2);
    expect(legendTypeCount(nodes, typesOf, 'process', new Set(['a', 'b']))).toBe(1);
  });

  it('counts a type whose nodes are all centres as none', () => {
    expect(legendTypeCount(nodes, typesOf, 'host', new Set(['d', 'e']))).toBe(0);
  });

  it('counts a node standing for several by its weight', () => {
    const weighted: ReadonlyArray<TestNode> = [{ id: 'g', types: ['host'], weight: 4 }, { id: 'h', types: ['host'] }];
    const weightOf = (node: TestNode): number => node.weight ?? 1;
    expect(legendTypeCount(weighted, typesOf, 'host', new Set(), weightOf)).toBe(5);
    expect(legendTypeCount(weighted, typesOf, 'host', new Set(['g']), weightOf)).toBe(1);
  });
});
