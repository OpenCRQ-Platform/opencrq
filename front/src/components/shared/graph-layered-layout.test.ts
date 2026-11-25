import { describe, expect, it } from 'vitest';
import type { LayeredLink, LayeredNode } from './graph-layered-layout';
import { laneRoute, layeredLayout, passRoute } from './graph-layered-layout';

const OPTIONS = { columnX: (level: number) => level * 200, gap: 100 };

const node = (id: string, level: number): LayeredNode => ({ id, level, halfHeight: 30 });
const link = (source: string, target: string): LayeredLink => ({ id: `${source}>${target}`, source, target });

/** A feeds B and C, B feeds D, A feeds D past B's column, and D closes a cycle back to A. */
const NODES = [node('a', 0), node('b', 1), node('c', 1), node('d', 2)];
const LINKS = [link('a', 'b'), link('a', 'c'), link('b', 'd'), link('a', 'd'), link('d', 'a')];

const shuffled = <T>(items: ReadonlyArray<T>): Array<T> => [...items.slice(2), ...items.slice(0, 2)].reverse();

describe('layeredLayout', () => {
  it('draws the same picture whatever order the nodes and links come in', () => {
    const first = layeredLayout(NODES, LINKS, OPTIONS);
    const second = layeredLayout(shuffled(NODES), shuffled(LINKS), OPTIONS);

    expect(second.positions).toEqual(first.positions);
    expect(second.backLanes).toEqual(first.backLanes);
    expect(second.waypoints).toEqual(first.waypoints);
  });

  it('puts each node in its column, and keeps two nodes of a column apart', () => {
    const { positions } = layeredLayout(NODES, LINKS, OPTIONS);

    expect(positions.get('a')?.x).toBe(0);
    expect(positions.get('d')?.x).toBe(400);
    expect(Math.abs((positions.get('b')?.y ?? 0) - (positions.get('c')?.y ?? 0))).toBeGreaterThanOrEqual(100);
  });

  it('sends the link against the reading to a lane under every node', () => {
    const { positions, backLanes } = layeredLayout(NODES, LINKS, OPTIONS);
    const lowest = Math.max(...[...positions.values()].map((point) => point.y + 30));

    expect([...backLanes.keys()]).toEqual(['d>a']);
    expect(backLanes.get('d>a')).toBeGreaterThan(lowest);
  });

  it('keeps a place for a link skipping a column, clear of the node there', () => {
    const { positions, waypoints } = layeredLayout(NODES, LINKS, OPTIONS);
    const [pass] = waypoints.get('a>d') ?? [];

    expect(pass.x).toBe(200);
    for (const id of ['b', 'c']) {
      expect(Math.abs(pass.y - (positions.get(id)?.y ?? 0))).toBeGreaterThanOrEqual(30 + 10);
    }
  });

  it('draws a child level with the node that feeds it', () => {
    const { positions } = layeredLayout([node('a', 0), node('b', 1), node('c', 2)], [link('a', 'b'), link('b', 'c')], OPTIONS);

    expect(positions.get('b')?.y).toBeCloseTo(positions.get('a')?.y ?? 0);
    expect(positions.get('c')?.y).toBeCloseTo(positions.get('a')?.y ?? 0);
  });

  it('orders a column to cross no link when it can', () => {
    const nodes = [node('a', 0), node('b', 0), node('x', 1), node('y', 1)];
    const { positions } = layeredLayout(nodes, [link('a', 'y'), link('b', 'x')], OPTIONS);
    const above = (first: string, second: string): boolean => (positions.get(first)?.y ?? 0) < (positions.get(second)?.y ?? 0);

    expect(above('a', 'b')).toBe(above('y', 'x'));
  });

  it('reads a graph whose links run right to left the other way round', () => {
    const { backLanes } = layeredLayout([node('a', 2), node('b', 1), node('c', 0)], [link('a', 'b'), link('b', 'c'), link('c', 'a')], OPTIONS);

    expect([...backLanes.keys()]).toEqual(['c>a']);
  });
});

describe('routes', () => {
  it('runs a skipping link through each place kept for it, entering every column level', () => {
    const route = passRoute({ x: 0, y: 0, reach: 10 }, { x: 400, y: 0, reach: 10 }, [{ x: 200, y: 80 }]);

    expect(route?.map((curve) => [curve.start, curve.end])).toEqual([
      [{ x: 10, y: 0 }, { x: 200, y: 80 }],
      [{ x: 200, y: 80 }, { x: 390, y: 0 }],
    ]);
    expect(route?.[0].c2.y).toBe(80);
  });

  it('takes a link closing a cycle down past its source, along the lane and up before its target', () => {
    const route = laneRoute({ x: 400, y: 0, reach: 10 }, { x: 0, y: 0, reach: 10 }, 300, 200);

    expect(route[0].start).toEqual({ x: 410, y: 0 });
    expect(route[0].end.x).toBe(500);
    expect(route[2].start.x).toBe(-100);
    expect(route[2].end).toEqual({ x: -10, y: 0 });
    expect(Math.max(...route.map((curve) => curve.end.y))).toBeLessThan(300);
  });
});
