import { describe, expect, it } from 'vitest';
import type { MovingNode } from './column-graph-forces';
import { collideForce, homeForce, letGo } from './column-graph-forces';

type TestNode = MovingNode & { id: string };

const node = (id: string, x: number, y: number, held = false): TestNode =>
  (held ? { id, x, y, vx: 0, vy: 0, fx: x, fy: y } : { id, x, y, vx: 0, vy: 0 });

const run = (force: ReturnType<typeof homeForce<TestNode>>, nodes: Array<TestNode>, alpha = 1): void => {
  force.initialize(nodes);
  force(alpha);
};

describe('homeForce', () => {
  it('draws a node towards its column, by the gap times the strength and the cooling factor', () => {
    const moving = node('a', 100, 0);

    run(homeForce<TestNode>(() => ({ x: 0 }), 0.5), [moving], 0.5);

    expect(moving.vx).toBe(-25);
    expect(moving.vy).toBe(0);
  });

  it('draws a node onto its ring along the radius, inwards from outside and outwards from inside', () => {
    const outside = node('out', 300, 0);
    const inside = node('in', 0, 50);

    run(homeForce<TestNode>(() => ({ radius: 100 }), 1), [outside, inside]);

    expect(outside.vx).toBe(-200);
    expect(inside.vy).toBe(50);
    expect(inside.vx).toBe(0);
  });

  it('leaves a node the reader dropped, and one with no home', () => {
    const held = node('held', 100, 100, true);
    const homeless = node('free', 100, 100);

    run(homeForce<TestNode>((candidate) => (candidate.id === 'free' ? null : { x: 0, y: 0 }), 1), [held, homeless]);

    expect(held.vx).toBe(0);
    expect(homeless.vx).toBe(0);
  });
});

describe('collideForce', () => {
  it('pushes two overlapping nodes apart, each by half, along the line between them', () => {
    const left = node('a', 0, 0);
    const right = node('b', 10, 0);

    run(collideForce<TestNode>(() => 10, 1), [left, right]);

    expect(left.vx).toBeLessThan(0);
    expect(right.vx).toBe(-(left.vx ?? 0));
    expect(left.vy).toBe(0);
  });

  it('leaves two nodes alone once they stand the sum of their radii apart', () => {
    const left = node('a', 0, 0);
    const right = node('b', 20, 0);

    run(collideForce<TestNode>(() => 10, 1), [left, right]);

    expect(left.vx).toBe(0);
    expect(right.vx).toBe(0);
  });

  it('moves only the free node away from a dropped one', () => {
    const held = node('held', 0, 0, true);
    const free = node('free', 5, 0);

    run(collideForce<TestNode>(() => 10, 1), [held, free]);

    expect(held.vx).toBe(0);
    expect(free.vx).toBeGreaterThan(0);
  });

  it('parts two nodes on one spot the same way on every run', () => {
    const first = [node('a', 0, 0), node('b', 0, 0)];
    const second = [node('a', 0, 0), node('b', 0, 0)];

    run(collideForce<TestNode>(() => 10, 1), first);
    run(collideForce<TestNode>(() => 10, 1), second);

    expect(first[0].vx).not.toBe(0);
    expect(first.map((each) => [each.vx, each.vy])).toEqual(second.map((each) => [each.vx, each.vy]));
  });
});

describe('letGo', () => {
  it('hands only the named nodes back to the forces', () => {
    const named = node('a', 1, 2, true);
    const other = node('b', 3, 4, true);

    letGo([named, other], new Set(['a']));

    expect(named.fx).toBeUndefined();
    expect(named.fy).toBeUndefined();
    expect(other.fx).toBe(3);
  });
});
