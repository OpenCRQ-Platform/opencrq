import { describe, expect, it } from 'vitest';
import { hitReach, isLitBeside, nearestNodeAt, neighbourIndex, nodeHitAt, pinUnlinkedBelow, placeCard, placeLoopTags, spreadPeersOnce } from './column-graph-utils';

describe('spreadPeersOnce', () => {
  it('pushes two nodes of one row apart, symmetrically', () => {
    const nodes = [{ x: 0, y: 0 }, { x: 20, y: 0 }];

    spreadPeersOnce(nodes, 'x', 100, 5, 1);

    expect(nodes[0].x).toBe(-40);
    expect(nodes[1].x).toBe(60);
  });

  it('separates two nodes the layout left on the very same spot', () => {
    const nodes = [{ x: 7, y: 3 }, { x: 7, y: 3 }];

    spreadPeersOnce(nodes, 'x', 100, 5, 1);

    expect(Math.abs((nodes[1].x ?? 0) - (nodes[0].x ?? 0))).toBe(100);
  });

  it('leaves alone nodes far enough apart, and nodes of different rows', () => {
    const nodes = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 5, y: 80 }];

    spreadPeersOnce(nodes, 'x', 100, 5, 1);

    expect(nodes.map((node) => node.x)).toEqual([0, 200, 5]);
  });

  it('pushes two nodes of one column apart when the free axis is the vertical one', () => {
    const nodes = [{ x: 0, y: 0 }, { x: 0, y: 20 }];

    spreadPeersOnce(nodes, 'y', 100, 5, 1);

    expect(nodes[0].y).toBe(-40);
    expect(nodes[1].y).toBe(60);
    expect(nodes.map((node) => node.x)).toEqual([0, 0]);
  });

  it('converges on a row the pass cannot settle in one go', () => {
    const nodes = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }];
    for (let pass = 0; pass < 12; pass += 1) {
      spreadPeersOnce(nodes, 'x', 100, 5, 0.5);
    }

    const sorted = nodes.map((node) => node.x ?? 0).sort((a, b) => a - b);
    expect(sorted[1] - sorted[0]).toBeGreaterThan(90);
    expect(sorted[2] - sorted[1]).toBeGreaterThan(90);
  });
});

describe('pinUnlinkedBelow', () => {
  it('pins a node no link holds under the lowest linked node, one row per such node of a column', () => {
    const nodes = [
      { id: 'a', x: 0, y: 10 },
      { id: 'b', x: 100, y: 50 },
      { id: 'lone-far', x: 0, y: -400 },
      { id: 'lone-near', x: 0, y: 20 },
      { id: 'lone-other-column', x: 100, y: 0 },
    ];

    pinUnlinkedBelow(nodes, new Set(['a', 'b']), 60);

    expect(nodes.map(({ id, y }) => [id, y])).toEqual([['a', 10], ['b', 50], ['lone-far', 110], ['lone-near', 170], ['lone-other-column', 110]]);
    expect(nodes.find((node) => node.id === 'lone-far')).toMatchObject({ fy: 110 });
  });

  it('leaves a node its caller pinned, and a drawing with no link, to themselves', () => {
    const pinned = [{ id: 'a', x: 0, y: 10 }, { id: 'lone', x: 0, y: -400, pinnedY: -400 }];
    pinUnlinkedBelow(pinned, new Set(['a']), 60);
    expect(pinned[1]).toEqual({ id: 'lone', x: 0, y: -400, pinnedY: -400 });

    const unlinked = [{ id: 'a', x: 0, y: 10 }, { id: 'b', x: 0, y: -400 }];
    pinUnlinkedBelow(unlinked, new Set(), 60);
    expect(unlinked.map((node) => node.y)).toEqual([10, -400]);
  });
});

describe('isLitBeside', () => {
  const index = neighbourIndex([{ source: 'a', target: 'b' }, { source: 'c', target: 'a' }, { source: 'b', target: 'd' }]);

  it('keeps the hovered node and its neighbours on either end of a link', () => {
    expect(['a', 'b', 'c', 'd'].filter((id) => isLitBeside(index, 'a', id))).toEqual(['a', 'b', 'c']);
  });

  it('keeps every node with no card open', () => {
    expect(isLitBeside(index, null, 'd')).toBe(true);
  });
});

describe('placeCard', () => {
  const canvas = { width: 800, height: 400 };
  const card = { width: 300, height: 120 };

  it('stands right of and below the pointer where it fits', () => {
    expect(placeCard({ x: 100, y: 50 }, canvas, card, 16)).toEqual({ left: 116, top: 66 });
  });

  it('flips to the left of the pointer near the right edge', () => {
    expect(placeCard({ x: 600, y: 50 }, canvas, card, 16)).toEqual({ left: 284, top: 66 });
  });

  it('rises to stay inside the canvas near its bottom, never above its top', () => {
    expect(placeCard({ x: 100, y: 380 }, canvas, card, 16).top).toBe(280);
    expect(placeCard({ x: 100, y: 380 }, canvas, { ...card, height: 500 }, 16).top).toBe(0);
  });
});

describe('nearestNodeAt', () => {
  const reach = (): number => 10;

  it('takes a point in the corner of a node\'s square as the node', () => {
    expect(nearestNodeAt([{ id: 'a', x: 0, y: 0 }], { x: 11, y: 11 }, reach)?.id).toBe('a');
  });

  it('picks the nearest of two nodes under the point, and none past their squares', () => {
    const nodes = [{ id: 'far', x: 0, y: 0 }, { id: 'near', x: 15, y: 0 }];

    expect(nearestNodeAt(nodes, { x: 10, y: 0 }, reach)?.id).toBe('near');
    expect(nearestNodeAt(nodes, { x: 0, y: 13 }, reach)).toBeUndefined();
  });
});

describe('hitReach', () => {
  it('keeps the ink of a node drawn larger than the minimum', () => {
    expect(hitReach(22, 12, 1)).toBe(22);
    expect(hitReach(22, 0, 0.5)).toBe(22);
  });

  it('grows a node drawn smaller than the minimum to it, in graph units that grow as the view zooms out', () => {
    expect(hitReach(22, 12, 0.3)).toBeCloseTo(40);
    expect(hitReach(22, 12, 0.1)).toBeCloseTo(120);
  });

  it('is a fixed number of screen pixels whatever the zoom, once past the ink', () => {
    for (const zoom of [0.1, 0.25, 0.4]) {
      expect(hitReach(22, 12, zoom) * zoom).toBeCloseTo(12);
    }
  });
});

describe('nodeHitAt', () => {
  const reach = (): number => 10;
  const always = (): boolean => true;
  const big = { id: 'big', x: 0, y: 0 };
  const small = { id: 'small', x: 0, y: 40 };
  const nodes = [big, small];
  const bigName = { nodeId: 'big', box: { x: 0, y: 40, halfWidth: 60, halfHeight: 12 } };

  it('takes a point on a name as its node', () => {
    expect(nodeHitAt(nodes, [bigName], { x: 40, y: 45 }, reach, always)?.id).toBe('big');
  });

  it('prefers the square of a node to a name painted over it', () => {
    expect(nodeHitAt(nodes, [bigName], { x: 0, y: 40 }, reach, always)?.id).toBe('small');
  });

  it('takes the name painted last where two overlap', () => {
    const second = { nodeId: 'small', box: { x: 0, y: 40, halfWidth: 60, halfHeight: 12 } };

    expect(nodeHitAt(nodes, [bigName, second], { x: 40, y: 45 }, reach, always)?.id).toBe('small');
  });

  it('finds nothing off the squares and the names', () => {
    expect(nodeHitAt(nodes, [bigName], { x: 200, y: 200 }, reach, always)).toBeUndefined();
  });

  it('passes over a node it is not allowed to hit, square and name alike', () => {
    const notBig = (node: { id: string }): boolean => node.id !== 'big';

    expect(nodeHitAt(nodes, [bigName], { x: 40, y: 45 }, reach, notBig)).toBeUndefined();
    expect(nodeHitAt(nodes, [], { x: 0, y: 0 }, reach, notBig)).toBeUndefined();
  });
});

describe('placeLoopTags', () => {
  const lane = (y: number) => ({ start: { x: 0, y }, c1: { x: 0, y }, c2: { x: 300, y }, end: { x: 300, y } });
  const half = { halfWidth: 10, halfHeight: 5 };

  it('puts the pill of a lane at its middle', () => {
    const [tag] = placeLoopTags([{ linkId: 'a', lane: lane(50) }], half, 2);

    expect(tag.box).toMatchObject({ x: 150, y: 50 });
  });

  it('moves along its lane a pill that would touch one placed before it', () => {
    const [first, second] = placeLoopTags([{ linkId: 'a', lane: lane(50) }, { linkId: 'b', lane: lane(52) }], half, 2);

    expect(second.box.y).toBe(52);
    expect(Math.abs(second.box.x - first.box.x)).toBeGreaterThanOrEqual(2 * half.halfWidth + 2);
  });

  it('keeps two pills of lanes a pill apart where they are', () => {
    const tags = placeLoopTags([{ linkId: 'a', lane: lane(50) }, { linkId: 'b', lane: lane(70) }], half, 2);

    expect(tags.map((tag) => tag.box.x)).toEqual([150, 150]);
  });

  it('keeps the middle of a lane that has no free spot left', () => {
    const lanes = Array.from({ length: 12 }, (_, index) => ({ linkId: `l${index}`, lane: lane(50) }));

    expect(placeLoopTags(lanes, { halfWidth: 40, halfHeight: 5 }, 2).at(-1)?.box.x).toBe(150);
  });
});
