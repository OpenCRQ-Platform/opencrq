import { describe, expect, it } from 'vitest';
import {
  EMPTY_SELECTION,
  invertedNodes,
  isAdditiveGesture,
  isOnly,
  keptIn,
  linksOfNodes,
  moveAlong,
  orphanedBy,
  pinWhereTheyStand,
  pointInPolygon,
  pointInRectangle,
  previewedNodeId,
  rectangleOf,
  selectionHighlight,
  selectionOf,
  strandedBy,
  toggleInSelection,
  withNeighbours,
  withNodes,
} from './column-graph-selection-utils';

const keys = { shiftKey: false, altKey: false, metaKey: false, ctrlKey: false };

describe('isAdditiveGesture', () => {
  it('adds with Shift, Alt or Cmd anywhere', () => {
    expect(isAdditiveGesture({ ...keys, shiftKey: true }, true)).toBe(true);
    expect(isAdditiveGesture({ ...keys, altKey: true }, false)).toBe(true);
    expect(isAdditiveGesture({ ...keys, metaKey: true }, true)).toBe(true);
  });

  it('adds with Control outside macOS only, where it opens the context menu', () => {
    expect(isAdditiveGesture({ ...keys, ctrlKey: true }, false)).toBe(true);
    expect(isAdditiveGesture({ ...keys, ctrlKey: true }, true)).toBe(false);
  });

  it('replaces the selection on a plain click', () => {
    expect(isAdditiveGesture(keys, false)).toBe(false);
  });
});

describe('toggleInSelection', () => {
  it('adds an element that is not selected and removes one that is', () => {
    const once = toggleInSelection(selectionOf({ kind: 'node', id: 'a' }), { kind: 'node', id: 'b' });
    expect([...once.nodeIds]).toEqual(['a', 'b']);

    const twice = toggleInSelection(once, { kind: 'node', id: 'a' });
    expect([...twice.nodeIds]).toEqual(['b']);
  });

  it('keeps nodes and links apart', () => {
    const selection = toggleInSelection(selectionOf({ kind: 'node', id: 'a' }), { kind: 'link', id: 'a' });
    expect([...selection.nodeIds]).toEqual(['a']);
    expect([...selection.linkIds]).toEqual(['a']);
  });
});

describe('previewedNodeId', () => {
  it('keeps the node the caller holds while fewer than two are picked', () => {
    expect(previewedNodeId([], 'a')).toBe('a');
    expect(previewedNodeId(['b'], null)).toBeNull();
    expect(previewedNodeId(['b'], 'a')).toBe('a');
  });

  it('shows the first picked node by default and the node the caller holds while it is picked', () => {
    expect(previewedNodeId(['b', 'c'], null)).toBe('b');
    expect(previewedNodeId(['b', 'c'], 'a')).toBe('b');
    expect(previewedNodeId(['b', 'c'], 'c')).toBe('c');
  });
});

describe('isOnly', () => {
  it('holds for the one element alone', () => {
    expect(isOnly(selectionOf({ kind: 'link', id: 'l' }), { kind: 'link', id: 'l' })).toBe(true);
    expect(isOnly(selectionOf({ kind: 'link', id: 'l' }), { kind: 'node', id: 'l' })).toBe(false);
    expect(isOnly(withNodes(selectionOf({ kind: 'node', id: 'a' }), ['b'], true), { kind: 'node', id: 'a' })).toBe(false);
  });
});

describe('withNodes', () => {
  it('adds to the selection, or replaces it with the links dropped', () => {
    const start = toggleInSelection(selectionOf({ kind: 'node', id: 'a' }), { kind: 'link', id: 'l' });

    expect(withNodes(start, ['b'], true)).toEqual({ nodeIds: new Set(['a', 'b']), linkIds: new Set(['l']) });
    expect(withNodes(start, ['b'], false)).toEqual({ nodeIds: new Set(['b']), linkIds: new Set() });
  });
});

describe('pointInPolygon', () => {
  const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];

  it('tells a point inside an outline from one outside', () => {
    expect(pointInPolygon(square, { x: 5, y: 5 })).toBe(true);
    expect(pointInPolygon(square, { x: 15, y: 5 })).toBe(false);
  });

  it('leaves out the notch of a concave outline', () => {
    const notched = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 5, y: 2 }, { x: 0, y: 10 }];
    expect(pointInPolygon(notched, { x: 5, y: 8 })).toBe(false);
    expect(pointInPolygon(notched, { x: 5, y: 1 })).toBe(true);
  });

  it('holds nothing with fewer than three points', () => {
    expect(pointInPolygon([{ x: 0, y: 0 }, { x: 10, y: 10 }], { x: 5, y: 5 })).toBe(false);
  });
});

describe('rectangleOf', () => {
  it('spans the same rectangle whichever way it was dragged', () => {
    const dragged = rectangleOf({ x: 10, y: 0 }, { x: 0, y: 10 });
    expect(dragged).toEqual({ left: 0, top: 0, right: 10, bottom: 10 });
    expect(pointInRectangle(dragged, { x: 3, y: 7 })).toBe(true);
    expect(pointInRectangle(dragged, { x: 11, y: 7 })).toBe(false);
  });
});

describe('withNeighbours', () => {
  const links = [{ source: 'a', target: 'b' }, { source: 'b', target: 'c' }, { source: 'd', target: 'a' }];

  it('grows one link further, both ways', () => {
    expect([...withNeighbours(new Set(['a']), links)].sort()).toEqual(['a', 'b', 'd']);
  });

  it('grows one more link at each call', () => {
    const once = withNeighbours(new Set(['a']), links);
    expect([...withNeighbours(once, links)].sort()).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('linksOfNodes', () => {
  const links = [{ id: 'ab', source: 'a', target: 'b' }, { id: 'ca', source: 'c', target: 'a' }, { id: 'bc', source: 'b', target: 'c' }];

  it('takes the links leaving, arriving at or touching the nodes', () => {
    expect([...linksOfNodes(new Set(['a']), links, 'outgoing')]).toEqual(['ab']);
    expect([...linksOfNodes(new Set(['a']), links, 'incoming')]).toEqual(['ca']);
    expect([...linksOfNodes(new Set(['a']), links, 'all')]).toEqual(['ab', 'ca']);
  });

  it('takes a link between two of the nodes once, whichever way it is asked for', () => {
    expect([...linksOfNodes(new Set(['a', 'b']), links, 'incoming')]).toEqual(['ab', 'ca']);
    expect([...linksOfNodes(new Set(['a', 'b']), links, 'outgoing')]).toEqual(['ab', 'bc']);
  });
});

describe('invertedNodes', () => {
  it('selects what was not selected among the nodes given', () => {
    expect([...invertedNodes(['a', 'b', 'c'], new Set(['b']))]).toEqual(['a', 'c']);
  });
});

describe('keptIn', () => {
  it('drops what is no longer drawn, and keeps the same object when nothing went', () => {
    const selection = withNodes(EMPTY_SELECTION, ['a', 'b'], false);

    expect(keptIn(selection, new Set(['a', 'b']), new Set())).toBe(selection);
    expect([...keptIn(selection, new Set(['a']), new Set()).nodeIds]).toEqual(['a']);
  });
});

describe('moveAlong', () => {
  it('moves and pins the selected nodes but the dragged one by the step', () => {
    const nodes: Array<{ id: string, x?: number, y?: number, fx?: number, fy?: number }> = [
      { id: 'dragged', x: 0, y: 0 },
      { id: 'along', x: 10, y: 10 },
      { id: 'left', x: 50, y: 50 },
    ];

    moveAlong(nodes, new Set(['dragged', 'along']), 'dragged', { x: 5, y: -2 });

    expect(nodes[0]).toEqual({ id: 'dragged', x: 0, y: 0 });
    expect(nodes[1]).toEqual({ id: 'along', x: 15, y: 8, fx: 15, fy: 8 });
    expect(nodes[2]).toEqual({ id: 'left', x: 50, y: 50 });
  });
});

describe('pinWhereTheyStand', () => {
  it('pins the nodes given where they are', () => {
    const nodes: Array<{ id: string, x?: number, y?: number, fx?: number, fy?: number }> = [{ id: 'a', x: 3, y: 4 }, { id: 'b', x: 1, y: 1 }];

    pinWhereTheyStand(nodes, new Set(['a']));

    expect(nodes).toEqual([{ id: 'a', x: 3, y: 4, fx: 3, fy: 4 }, { id: 'b', x: 1, y: 1 }]);
  });
});

describe('selectionHighlight', () => {
  const links = [
    { id: 'ab', source: 'a', target: 'b' },
    { id: 'bc', source: 'b', target: 'c' },
    { id: 'cd', source: 'c', target: 'd' },
    { id: 'de', source: 'd', target: 'e' },
  ];

  it('should light nothing apart for an empty selection', () => {
    expect(selectionHighlight(EMPTY_SELECTION, links)).toBeNull();
  });

  it('should light the selected nodes, their links and their direct neighbours, the union for several', () => {
    const lit = selectionHighlight({ nodeIds: new Set(['b', 'e']), linkIds: new Set() }, links);
    expect([...(lit?.nodeIds ?? [])].sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect([...(lit?.linkIds ?? [])].sort()).toEqual(['ab', 'bc', 'de']);
  });

  it('should light a selected link and its two ends', () => {
    const lit = selectionHighlight({ nodeIds: new Set(), linkIds: new Set(['cd']) }, links);
    expect([...(lit?.nodeIds ?? [])].sort()).toEqual(['c', 'd']);
    expect([...(lit?.linkIds ?? [])]).toEqual(['cd']);
  });
});

describe('strandedBy', () => {
  const nodes = ['root', 'a', 'b', 'c', 'd'];
  const links = [
    { source: 'a', target: 'root' },
    { source: 'b', target: 'a' },
    { source: 'c', target: 'b' },
    { source: 'd', target: 'root' },
    { source: 'c', target: 'd' },
  ];

  it('keeps what another path still reaches, and strands what hung only on the hidden nodes', () => {
    expect(strandedBy(new Set(['a']), ['root'], nodes, links)).toEqual(new Set());
    expect(strandedBy(new Set(['a', 'd']), ['root'], nodes, links)).toEqual(new Set(['b', 'c']));
  });

  it('leaves a node that no root reached before the hide', () => {
    expect(strandedBy(new Set(['a', 'd']), ['root'], [...nodes, 'island'], links)).toEqual(new Set(['b', 'c']));
  });

  it('strands nothing once the roots themselves are hidden', () => {
    expect(strandedBy(new Set(['root']), ['root'], nodes, links)).toEqual(new Set());
  });
});

describe('orphanedBy', () => {
  const queried = ['r1', 'r2'];
  const nodes = ['r1', 'r2', 'party', 'shared', 'resource', 'island'];
  const links = [
    { source: 'r1', target: 'party' },
    { source: 'r1', target: 'shared' },
    { source: 'r2', target: 'shared' },
    { source: 'resource', target: 'party' },
  ];

  it('takes along what only the hidden node of the query reached, and keeps what another one still reaches', () => {
    expect(orphanedBy(new Set(['r1']), queried, nodes, links)).toEqual(new Set(['party', 'resource']));
  });

  it('takes a counterpart alone, unless nodes hung only on it', () => {
    expect(orphanedBy(new Set(['shared']), queried, nodes, links)).toEqual(new Set());
    expect(orphanedBy(new Set(['party']), queried, nodes, links)).toEqual(new Set(['resource']));
  });

  it('never takes a node of the query along, and takes every counterpart once the whole query is hidden', () => {
    expect(orphanedBy(new Set(['shared', 'party']), queried, nodes, links)).toEqual(new Set(['resource']));
    expect(orphanedBy(new Set(queried), queried, nodes, links)).toEqual(new Set(['party', 'shared', 'resource']));
  });
});
