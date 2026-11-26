import { describe, expect, it } from 'vitest';
import type { MovingNode } from './column-graph-forces';
import { clusterForce, collideForce, degreeCharge, freeIds, homeForce, letGo, linkTie, nameFootprint, settle, unheldIds } from './column-graph-forces';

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

    run(collideForce<TestNode>(() => ({ radius: 10 }), 1), [left, right]);

    expect(left.vx).toBeLessThan(0);
    expect(right.vx).toBe(-(left.vx ?? 0));
    expect(left.vy).toBe(0);
  });

  it('leaves two nodes alone once they stand the sum of their radii apart', () => {
    const left = node('a', 0, 0);
    const right = node('b', 20, 0);

    run(collideForce<TestNode>(() => ({ radius: 10 }), 1), [left, right]);

    expect(left.vx).toBe(0);
    expect(right.vx).toBe(0);
  });

  it('moves only the free node away from a dropped one', () => {
    const held = node('held', 0, 0, true);
    const free = node('free', 5, 0);

    run(collideForce<TestNode>(() => ({ radius: 10 }), 1), [held, free]);

    expect(held.vx).toBe(0);
    expect(free.vx).toBeGreaterThan(0);
  });

  it('parts two nodes on one spot the same way on every run', () => {
    const first = [node('a', 0, 0), node('b', 0, 0)];
    const second = [node('a', 0, 0), node('b', 0, 0)];

    run(collideForce<TestNode>(() => ({ radius: 10 }), 1), first);
    run(collideForce<TestNode>(() => ({ radius: 10 }), 1), second);

    expect(first[0].vx).not.toBe(0);
    expect(first.map((each) => [each.vx, each.vy])).toEqual(second.map((each) => [each.vx, each.vy]));
  });
});

describe('collideForce with boxes', () => {
  const box = { halfWidth: 60, halfHeight: 20 };

  it('parts two boxes one above the other upright, where they overlap least, though they stand closer across', () => {
    const upper = node('a', 0, 0);
    const lower = node('b', 10, 30);

    run(collideForce<TestNode>(() => box, 1), [upper, lower]);

    expect(upper.vx).toBe(0);
    expect(upper.vy).toBe(-5);
    expect(lower.vy).toBe(5);
  });

  it('parts two boxes side by side across', () => {
    const left = node('a', 0, 0);
    const right = node('b', 100, 5);

    run(collideForce<TestNode>(() => box, 1), [left, right]);

    expect(left.vx).toBe(-10);
    expect(right.vx).toBe(10);
    expect(left.vy).toBe(0);
  });

  it('weighs each overlap against the boxes\' size on its axis, so a cluster of wide boxes spreads across', () => {
    const left = node('a', 0, 0);
    const right = node('b', 90, 20);

    run(collideForce<TestNode>(() => box, 1), [left, right]);

    expect(left.vx).toBe(-15);
    expect(right.vx).toBe(15);
    expect(left.vy).toBe(0);
  });

  it('leaves two boxes alone once they clear on one axis, however close they stand on the other', () => {
    const left = node('a', 0, 0);
    const right = node('b', 10, 40);

    run(collideForce<TestNode>(() => box, 1), [left, right]);

    expect(left.vx).toBe(0);
    expect(left.vy).toBe(0);
  });

  it('holds a disc against a box as the square around it', () => {
    const disc = node('disc', 0, 0);
    const boxed = node('box', 0, 25);

    run(collideForce<TestNode>((candidate) => (candidate.id === 'disc' ? { radius: 10 } : box), 1), [disc, boxed]);

    expect(disc.vy).toBe(-2.5);
    expect(boxed.vy).toBe(2.5);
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

describe('settle', () => {
  const OPTIONS = { alphaMin: 0.002, alphaDecay: 0.0228, velocityDecay: 0.35, maxTicks: 1000 };

  it('runs the forces to rest without moving a node held in place', () => {
    const nodes: Array<MovingNode & { id: string }> = [{ id: 'free', x: 300, y: -200 }, { id: 'held', x: 50, y: 50, fx: 50, fy: 50 }];
    const pull = homeForce<MovingNode>(() => ({ x: 0, y: 0 }), 1);
    pull.initialize(nodes);

    settle(nodes, [pull], OPTIONS);

    expect(Math.abs(nodes[0].x ?? 0)).toBeLessThan(1);
    expect(Math.abs(nodes[0].y ?? 0)).toBeLessThan(1);
    expect([nodes[1].x, nodes[1].y]).toEqual([50, 50]);
  });

  it('stops once the cooling factor falls under its floor', () => {
    let ticks = 0;
    settle([{ x: 0, y: 0 }], [() => {
      ticks += 1;
    }], OPTIONS);

    expect(ticks).toBe(Math.ceil(Math.log(OPTIONS.alphaMin) / Math.log(1 - OPTIONS.alphaDecay)));
  });
});

describe('clusterForce', () => {
  const grouped = (id: string, x: number, y: number): TestNode & { group?: string } => ({ ...node(id, x, y), group: id.split('-')[0] });
  const groupOf = (candidate: TestNode & { group?: string }): string | undefined => candidate.group;

  it('draws the members of a group towards their centroid by the gap, the strength and the cooling factor', () => {
    const left = grouped('a-1', 0, 0);
    const right = grouped('a-2', 100, 40);
    const force = clusterForce(groupOf, 0.5, () => false);
    force.initialize([left, right]);

    force(0.5);

    expect(left.vx).toBe(12.5);
    expect(left.vy).toBe(5);
    expect(right.vx).toBe(-12.5);
    expect(right.vy).toBe(-5);
  });

  it('pulls on the vertical axis alone when the columns hold the horizontal one', () => {
    const top = grouped('a-1', 0, 0);
    const bottom = grouped('a-2', 100, 40);
    const force = clusterForce(groupOf, 0.5, () => true);
    force.initialize([top, bottom]);

    force(1);

    expect(top.vx).toBe(0);
    expect(top.vy).toBe(10);
  });

  it('leaves a node alone in its group, one with no group and one the reader dropped', () => {
    const alone = grouped('a-1', 0, 0);
    const homeless = { ...node('free', 50, 50), group: undefined };
    const held = { ...node('b-1', 10, 10, true), group: 'b' };
    const mate = grouped('b-2', 200, 200);
    const force = clusterForce(groupOf, 1, () => false);
    force.initialize([alone, homeless, held, mate]);

    force(1);

    expect([alone.vx, homeless.vx, held.vx]).toEqual([0, 0, 0]);
    expect(mate.vx).toBe(-95);
  });
});

describe('linkTie', () => {
  it('leaves the pull and the rest length as they are at the middle', () => {
    expect(linkTie(0.5)).toEqual({ pull: 1, slack: 1 });
  });

  it('pulls a tight link harder and shorter, and a loose one softer and longer', () => {
    const tight = linkTie(1);
    const loose = linkTie(0);

    expect(tight.pull).toBe(2);
    expect(loose.pull).toBe(0.5);
    expect(tight.slack).toBeLessThan(1);
    expect(loose.slack).toBeGreaterThan(1);
  });
});

describe('degreeCharge', () => {
  it('gives the average node the base, a hub more and a leaf less', () => {
    expect(degreeCharge(-420, 4, 4)).toBe(-420);
    expect(degreeCharge(-420, 8, 4)).toBe(-630);
    expect(degreeCharge(-420, 1, 4)).toBe(-262.5);
  });

  it('keeps the base for a drawing with no link', () => {
    expect(degreeCharge(-420, 0, 0)).toBe(-420);
  });
});

describe('nameFootprint', () => {
  it('covers the node and the name drawn under it, a margin past the wider of the two', () => {
    expect(nameFootprint(20, 40, 75, 8)).toEqual({ halfWidth: 83, halfHeight: 48 });
    expect(nameFootprint(20, 40, 10, 8)).toEqual({ halfWidth: 36, halfHeight: 48 });
  });
});

describe('unheldIds', () => {
  it('should name every node the reader does not hold, and none of the held ones', () => {
    const nodes = [node('a', 0, 0), node('b', 1, 1, true), node('c', 2, 2)];

    expect(unheldIds(nodes, new Set(['b']))).toEqual(new Set(['a', 'c']));
  });

  it('should leave the pins of the reader in place once those it names are let go', () => {
    const nodes = [node('a', 0, 0, true), node('b', 1, 1, true), node('c', 2, 2, true)];

    letGo(nodes, unheldIds(nodes, new Set(['b'])));

    expect(nodes.map((each) => each.fx)).toEqual([undefined, 1, undefined]);
  });
});

describe('a re-layout of the free nodes', () => {
  const OPTIONS = { alphaMin: 0.002, alphaDecay: 0.0228, velocityDecay: 0.35, maxTicks: 1000 };

  it('should name only the nodes pinned on neither axis', () => {
    const nodes: Array<TestNode> = [node('free', 0, 0), node('held', 1, 1, true), { id: 'half', x: 2, y: 2, fx: 2 }];

    expect(freeIds(nodes)).toEqual(new Set(['free']));
  });

  it('should move the free nodes and leave every pinned node where it stands', () => {
    const nodes = [node('free', 300, -200), node('reader', 50, 50, true), node('saved', -80, 20, true)];
    const pull = homeForce<TestNode>(() => ({ x: 0, y: 0 }), 1);
    pull.initialize(nodes);
    const free = freeIds(nodes);

    letGo(nodes, free);
    settle(nodes, [pull], OPTIONS);

    expect(Math.abs(nodes[0].x ?? 0)).toBeLessThan(1);
    expect([nodes[1].x, nodes[1].y, nodes[1].fx, nodes[1].fy]).toEqual([50, 50, 50, 50]);
    expect([nodes[2].x, nodes[2].y, nodes[2].fx, nodes[2].fy]).toEqual([-80, 20, -80, 20]);
  });
});
