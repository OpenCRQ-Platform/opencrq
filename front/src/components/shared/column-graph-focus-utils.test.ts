import { describe, expect, it } from 'vitest';
import { centreNameHalfWidth, focusChipNames, focusChipText, focusFadedIds, focusSpacing, glideAlong, recallNodes, rememberNodes } from './column-graph-focus-utils';
import { layOutAroundCentres } from './radial-layout-utils';

describe('centreNameHalfWidth', () => {
  it('grows as the drawing is zoomed out', () => {
    expect(centreNameHalfWidth(0.3)).toBeGreaterThan(centreNameHalfWidth(0.6));
    expect(centreNameHalfWidth(0.6)).toBeGreaterThan(centreNameHalfWidth(1.2));
    expect(centreNameHalfWidth(1.2)).toBeGreaterThan(centreNameHalfWidth(4));
  });

  it('keeps three centres of that width apart from each other', () => {
    const halfWidth = centreNameHalfWidth(0.5);
    const box = { halfWidth, above: 8, below: 48 };
    const { placements } = layOutAroundCentres(['a', 'b', 'c'], [], ['a', 'b', 'c'], {
      ringGap: 36,
      minArc: 40,
      boxes: new Map([['a', box], ['b', box], ['c', box]]),
    });
    const placed = ['a', 'b', 'c'].map((id) => placements.get(id) ?? { x: 0, y: 0 });

    for (const [index, first] of placed.entries()) {
      for (const second of placed.slice(index + 1)) {
        const apart = Math.abs(first.x - second.x) >= halfWidth * 2 || Math.abs(first.y - second.y) >= box.above + box.below;
        expect(apart).toBe(true);
      }
    }
  });
});

describe('rememberNodes and recallNodes', () => {
  it('give back the exact positions and pins, a node that was free staying free', () => {
    const nodes = [
      { id: 'pinned', x: 10, y: 20, fx: 10, fy: 20 },
      { id: 'free', x: 30, y: 40, fx: undefined, fy: undefined },
    ];
    const memory = rememberNodes(nodes);

    glideAlong(nodes.map((node) => ({ node, from: { x: node.x, y: node.y }, to: { x: 500, y: 600 } })), 1);
    expect(nodes[1]).toMatchObject({ x: 500, y: 600, fx: 500, fy: 600 });
    recallNodes(nodes, memory);

    expect(nodes[0]).toMatchObject({ x: 10, y: 20, fx: 10, fy: 20, vx: 0, vy: 0 });
    expect(nodes[1]).toMatchObject({ x: 30, y: 40, fx: undefined, fy: undefined, vx: 0, vy: 0 });
  });

  it('leaves a node that was not remembered where it stands', () => {
    const late = { id: 'late', x: 1, y: 2 };

    recallNodes([late], rememberNodes([]));

    expect(late).toEqual({ id: 'late', x: 1, y: 2 });
  });
});

describe('glideAlong', () => {
  const node = { id: 'a', x: 0, y: 0 };
  const moves = [{ node, from: { x: 0, y: 0 }, to: { x: 100, y: -50 } }];

  it('starts where the node stands and ends on its target, pinned there', () => {
    glideAlong(moves, 0);
    expect(node).toMatchObject({ x: 0, y: 0, fx: 0, fy: 0 });

    glideAlong(moves, 1);
    expect(node).toMatchObject({ x: 100, y: -50, fx: 100, fy: -50 });
  });

  it('is eased: halfway is half of the way', () => {
    glideAlong(moves, 0.5);

    expect(node.x).toBeCloseTo(50);
    expect(node.y).toBeCloseTo(-25);
  });
});

describe('focusSpacing', () => {
  it('follows the widest node drawn', () => {
    expect(focusSpacing([10, 22, 5]).ringGap).toBe(focusSpacing([22]).ringGap);
    expect(focusSpacing([44]).ringGap).toBeGreaterThan(focusSpacing([22]).ringGap);
  });
});

describe('focusFadedIds', () => {
  it('lists the unreachable nodes and the links touching them', () => {
    const faded = focusFadedIds(['x', 'y'], [
      { id: 'l1', source: 'a', target: 'b' },
      { id: 'l2', source: 'x', target: 'y' },
    ]);

    expect([...faded].sort()).toEqual(['l2', 'x', 'y']);
  });
});

describe('focusChipNames', () => {
  it('shows the first two names and counts the rest', () => {
    expect(focusChipNames(['A', 'B', 'C', 'D'])).toEqual({ shown: ['A', 'B'], more: 2 });
    expect(focusChipNames(['A', 'B'])).toEqual({ shown: ['A', 'B'], more: 0 });
    expect(focusChipNames(['A'])).toEqual({ shown: ['A'], more: 0 });
  });
});

describe('focusChipText', () => {
  it('lists up to two names and counts the rest', () => {
    expect(focusChipText(['A', 'B', 'C'])).toBe('A, B +1');
    expect(focusChipText(['A', 'B'])).toBe('A, B');
    expect(focusChipText(['A'])).toBe('A');
  });

  it('cuts a long name so the second one stays in sight', () => {
    expect(focusChipText(['A very long asset name indeed', 'Second'])).toBe('A very l…, Second');
  });
});
