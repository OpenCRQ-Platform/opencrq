import { describe, expect, it } from 'vitest';
import { shortestPath } from './column-graph-path-utils';

const link = (source: string, target: string): { id: string, source: string, target: string } => ({ id: `${source}-${target}`, source, target });

const sorted = (ids: ReadonlySet<string> | undefined): Array<string> => [...(ids ?? [])].sort();

describe('shortestPath', () => {
  it('lights the nodes and links of the shortest route, whatever the direction of the links', () => {
    const links = [link('a', 'b'), link('c', 'b'), link('c', 'd'), link('a', 'x'), link('x', 'y'), link('y', 'z'), link('z', 'd')];
    const path = shortestPath(links, 'a', 'd');
    expect(sorted(path?.nodeIds)).toEqual(['a', 'b', 'c', 'd']);
    expect(sorted(path?.linkIds)).toEqual(['a-b', 'c-b', 'c-d']);
  });

  it('lights every route of the shortest length', () => {
    const links = [link('a', 'b'), link('b', 'd'), link('a', 'c'), link('c', 'd'), link('b', 'c')];
    const path = shortestPath(links, 'a', 'd');
    expect(sorted(path?.nodeIds)).toEqual(['a', 'b', 'c', 'd']);
    expect(sorted(path?.linkIds)).toEqual(['a-b', 'a-c', 'b-d', 'c-d']);
  });

  it('lights both links joining the same two nodes', () => {
    const links = [link('a', 'b'), link('b', 'a')];
    expect(sorted(shortestPath(links, 'a', 'b')?.linkIds)).toEqual(['a-b', 'b-a']);
  });

  it('answers null for two nodes the links do not connect', () => {
    expect(shortestPath([link('a', 'b'), link('c', 'd')], 'a', 'd')).toBeNull();
    expect(shortestPath([], 'a', 'b')).toBeNull();
  });

  it('lights the node alone from a node to itself', () => {
    expect(shortestPath([link('a', 'b')], 'a', 'a')).toEqual({ nodeIds: new Set(['a']), linkIds: new Set() });
  });
});
