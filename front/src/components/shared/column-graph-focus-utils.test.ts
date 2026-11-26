import { describe, expect, it } from 'vitest';
import { focusChipNames, focusFadedIds, focusSpacing, glideAlong, recallNodes, rememberNodes } from './column-graph-focus-utils';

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
  it('keeps the arc a node needs between a floor and a ceiling', () => {
    expect(focusSpacing([]).minArc).toBe(80);
    expect(focusSpacing([60]).minArc).toBe(120);
    expect(focusSpacing([200, 10]).minArc).toBe(140);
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
