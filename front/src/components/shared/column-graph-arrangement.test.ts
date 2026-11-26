import { describe, expect, it } from 'vitest';
import type { MovingNode } from './column-graph-forces';
import { arrangementToSave, pinSaved, placeBesideSavedNeighbours, positionsSignature } from './column-graph-arrangement';

type TestNode = MovingNode & { id: string };

const node = (id: string, x: number, y: number, held = false): TestNode =>
  (held ? { id, x, y, fx: x, fy: y } : { id, x, y });

describe('positionsSignature', () => {
  it('should not depend on the order of the positions', () => {
    expect(positionsSignature([{ nodeId: 'a', x: 1, y: 2 }, { nodeId: 'b', x: 3, y: 4 }]))
      .toBe(positionsSignature([{ nodeId: 'b', x: 3, y: 4 }, { nodeId: 'a', x: 1, y: 2 }]));
  });
});

describe('arrangementToSave', () => {
  it('should save the held nodes in whole graph units, and keep the saved place of a node the drawing leaves out', () => {
    const nodes = [node('a', 10.4, -20.6, true), node('b', 5, 5), node('c', 1, 1, true)];

    const saved = arrangementToSave(nodes, new Set(['a', 'c']), [
      { nodeId: 'hidden', x: 100, y: 100 },
      { nodeId: 'b', x: 7, y: 7 },
    ]);

    expect(saved).toEqual([
      { nodeId: 'hidden', x: 100, y: 100 },
      { nodeId: 'a', x: 10, y: -21 },
      { nodeId: 'c', x: 1, y: 1 },
    ]);
  });
});

describe('arrangementToSave with nodes released in this view', () => {
  const saved = [{ nodeId: 'a', x: 1, y: 1 }, { nodeId: 'b', x: 2, y: 2 }];

  it('should keep the saved place of a node let go of here, which stays pinned for everyone else', () => {
    const nodes = [node('a', 50, 50), node('b', 60, 60), node('c', 9, 9, true)];

    expect(arrangementToSave(nodes, new Set(['c']), saved, new Set(['a', 'b']))).toEqual([
      { nodeId: 'a', x: 1, y: 1 },
      { nodeId: 'b', x: 2, y: 2 },
      { nodeId: 'c', x: 9, y: 9 },
    ]);
  });

  it('should save where a released node stands once the reader holds it again', () => {
    const nodes = [node('a', 50.2, 50, true), node('b', 60, 60)];

    expect(arrangementToSave(nodes, new Set(['a']), saved, new Set(['a', 'b']))).toEqual([
      { nodeId: 'b', x: 2, y: 2 },
      { nodeId: 'a', x: 50, y: 50 },
    ]);
  });
});

describe('pinSaved', () => {
  it('should pin each saved node at its place and leave the others to the forces', () => {
    const nodes = [node('a', 0, 0), node('b', 0, 0)];

    const pinned = pinSaved(nodes, [{ nodeId: 'a', x: 50, y: -30 }, { nodeId: 'gone', x: 1, y: 1 }]);

    expect([...pinned]).toEqual(['a']);
    expect(nodes[0]).toMatchObject({ x: 50, y: -30, fx: 50, fy: -30 });
    expect(nodes[1].fx).toBeUndefined();
  });

  it('should pin only the nodes it is given ids of', () => {
    const nodes = [node('a', 0, 0), node('b', 0, 0)];

    const pinned = pinSaved(nodes, [{ nodeId: 'a', x: 1, y: 1 }, { nodeId: 'b', x: 2, y: 2 }], new Set(['b']));

    expect([...pinned]).toEqual(['b']);
    expect(nodes[0].fx).toBeUndefined();
  });
});

describe('placeBesideSavedNeighbours', () => {
  it('should start a node with no saved place beside its saved neighbours, without moving them', () => {
    const nodes = [node('a', 100, 0, true), node('b', 300, 0, true), node('new', -900, -900)];

    placeBesideSavedNeighbours(nodes, [{ source: 'new', target: 'a' }, { source: { id: 'b' }, target: { id: 'new' } }], new Set(['a', 'b']));

    expect(Math.hypot((nodes[2].x ?? 0) - 200, nodes[2].y ?? 0)).toBeCloseTo(40);
    expect(nodes[0]).toMatchObject({ x: 100, y: 0 });
  });

  it('should leave a node linked to no saved node where it starts', () => {
    const nodes = [node('a', 100, 0, true), node('lone', -5, 7), node('other', 3, 3)];

    placeBesideSavedNeighbours(nodes, [{ source: 'lone', target: 'other' }], new Set(['a']));

    expect(nodes[1]).toMatchObject({ x: -5, y: 7 });
  });

  it('should spread two arrivals about the same neighbour apart', () => {
    const nodes = [node('a', 0, 0, true), node('n1', 0, 0), node('n2', 0, 0)];

    placeBesideSavedNeighbours(nodes, [{ source: 'n1', target: 'a' }, { source: 'n2', target: 'a' }], new Set(['a']));

    expect(Math.hypot((nodes[1].x ?? 0) - (nodes[2].x ?? 0), (nodes[1].y ?? 0) - (nodes[2].y ?? 0))).toBeGreaterThan(20);
  });
});
