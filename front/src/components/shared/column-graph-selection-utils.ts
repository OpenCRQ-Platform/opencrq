import type { Point } from './column-graph-geometry';

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);

/** What the reader picked on a graph, beyond the one element its caller shows the details of. */
export interface GraphSelection {
  nodeIds: ReadonlySet<string>,
  linkIds: ReadonlySet<string>,
}

export const EMPTY_SELECTION: GraphSelection = { nodeIds: new Set(), linkIds: new Set() };

export type SelectedElement = { kind: 'node', id: string } | { kind: 'link', id: string };

type Modifiers = Pick<MouseEvent, 'shiftKey' | 'altKey' | 'metaKey' | 'ctrlKey'>;

/** Control adds to the selection outside macOS only, where a Control click opens the context menu. */
export const isAdditiveGesture = (event: Modifiers, isMac = IS_MAC): boolean =>
  event.shiftKey || event.altKey || event.metaKey || (event.ctrlKey && !isMac);

export const selectionSize = (selection: GraphSelection): number => selection.nodeIds.size + selection.linkIds.size;

export const selectionOf = (element: SelectedElement | null): GraphSelection => {
  if (element === null) {
    return EMPTY_SELECTION;
  }
  return element.kind === 'node'
    ? { nodeIds: new Set([element.id]), linkIds: new Set() }
    : { nodeIds: new Set(), linkIds: new Set([element.id]) };
};

export const isElement = (element: SelectedElement | null, kind: SelectedElement['kind'], id: string): boolean =>
  element !== null && element.kind === kind && element.id === id;

export const sameElement = (first: SelectedElement | null, second: SelectedElement | null): boolean =>
  first === null || second === null ? first === second : isElement(first, second.kind, second.id);

/** Whether the selection holds that element and nothing else. */
export const isOnly = (selection: GraphSelection, element: SelectedElement): boolean =>
  selectionSize(selection) === 1 && (element.kind === 'node' ? selection.nodeIds : selection.linkIds).has(element.id);

export const toggleInSelection = (selection: GraphSelection, element: SelectedElement): GraphSelection => {
  const ids = new Set(element.kind === 'node' ? selection.nodeIds : selection.linkIds);
  if (!ids.delete(element.id)) {
    ids.add(element.id);
  }
  return element.kind === 'node' ? { nodeIds: ids, linkIds: selection.linkIds } : { nodeIds: selection.nodeIds, linkIds: ids };
};

/** Adds the nodes, or puts them in place of the selection, the links of which go with it. */
export const withNodes = (selection: GraphSelection, nodeIds: Iterable<string>, additive: boolean): GraphSelection => (additive
  ? { nodeIds: new Set([...selection.nodeIds, ...nodeIds]), linkIds: selection.linkIds }
  : { nodeIds: new Set(nodeIds), linkIds: new Set() });

/** Even-odd rule: a point on an outline crossing itself is inside where the outline wraps it an odd number of times. */
export const pointInPolygon = (polygon: ReadonlyArray<Point>, point: Point): boolean => {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const a = polygon[index];
    const b = polygon[previous];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
};

/** The rectangle two corners span, whichever way the reader dragged. */
export const rectangleOf = (from: Point, to: Point): { left: number, top: number, right: number, bottom: number } => ({
  left: Math.min(from.x, to.x),
  top: Math.min(from.y, to.y),
  right: Math.max(from.x, to.x),
  bottom: Math.max(from.y, to.y),
});

export const pointInRectangle = (rectangle: ReturnType<typeof rectangleOf>, point: Point): boolean =>
  point.x >= rectangle.left && point.x <= rectangle.right && point.y >= rectangle.top && point.y <= rectangle.bottom;

/** The selected nodes and every node one link away from one of them, through the links drawn. */
export const withNeighbours = (nodeIds: ReadonlySet<string>, links: ReadonlyArray<{ source: string, target: string }>): Set<string> => {
  const grown = new Set(nodeIds);
  for (const { source, target } of links) {
    if (nodeIds.has(source)) {
      grown.add(target);
    }
    if (nodeIds.has(target)) {
      grown.add(source);
    }
  }
  return grown;
};

export type LinksOfNodes = 'all' | 'incoming' | 'outgoing';

/** The links of `links` arriving at (`incoming`), leaving (`outgoing`) or touching (`all`) one of `nodeIds`. */
export const linksOfNodes = (
  nodeIds: ReadonlySet<string>,
  links: ReadonlyArray<{ id: string, source: string, target: string }>,
  which: LinksOfNodes,
): Set<string> => new Set(links
  .filter(({ source, target }) => (which !== 'incoming' && nodeIds.has(source)) || (which !== 'outgoing' && nodeIds.has(target)))
  .map(({ id }) => id));

/**
 * How what a start brought onto a graph is found again: along links walked either way, or along
 * links followed in their direction or against it but never both on one path, for a graph built by
 * walking its links one way from each start.
 */
export type GraphWalk = 'either-way' | 'along-links';

type Ends = { source: string, target: string };

const walked = (roots: ReadonlyArray<string>, links: ReadonlyArray<Ends>, excluded: ReadonlySet<string>, step: (link: Ends) => Array<[string, string]>): Set<string> => {
  const next = new Map<string, Array<string>>();
  for (const link of links.filter(({ source, target }) => !excluded.has(source) && !excluded.has(target))) {
    for (const [from, to] of step(link)) {
      next.set(from, [...(next.get(from) ?? []), to]);
    }
  }
  const reached = new Set(roots.filter((id) => !excluded.has(id)));
  const queue = [...reached];
  for (let node = queue.pop(); node !== undefined; node = queue.pop()) {
    for (const other of next.get(node) ?? []) {
      if (!reached.has(other)) {
        reached.add(other);
        queue.push(other);
      }
    }
  }
  return reached;
};

const broughtBy = (roots: ReadonlyArray<string>, links: ReadonlyArray<Ends>, excluded: ReadonlySet<string>, walk: GraphWalk): Set<string> => (walk === 'either-way'
  ? walked(roots, links, excluded, ({ source, target }) => [[source, target], [target, source]])
  : new Set([
    ...walked(roots, links, excluded, ({ source, target }) => [[source, target]]),
    ...walked(roots, links, excluded, ({ source, target }) => [[target, source]]),
  ]));

/**
 * The nodes the starts brought onto the graph that `hiddenIds` cut off from every start still drawn:
 * a node two starts brought stays while either is. A start only leaves when hidden itself, and
 * hiding every start takes all they brought; a node no start brought stays.
 */
export const orphanedBy = (
  hiddenIds: ReadonlySet<string>,
  startIds: ReadonlyArray<string>,
  nodeIds: ReadonlyArray<string>,
  links: ReadonlyArray<Ends>,
  walk: GraphWalk = 'either-way',
): Set<string> => {
  const drawn = new Set(nodeIds);
  const starts = startIds.filter((id) => drawn.has(id));
  const before = broughtBy(starts, links, new Set(), walk);
  const after = broughtBy(starts, links, hiddenIds, walk);
  return new Set(nodeIds.filter((id) => before.has(id) && !after.has(id) && !hiddenIds.has(id)));
};

/** Links are left out: the inverse of a set of links is rarely what a reader means. */
export const invertedNodes = (allIds: ReadonlyArray<string>, selected: ReadonlySet<string>): Set<string> =>
  new Set(allIds.filter((id) => !selected.has(id)));

/** The selection without what is no longer drawn. */
export const keptIn = (selection: GraphSelection, nodeIds: ReadonlySet<string>, linkIds: ReadonlySet<string>): GraphSelection => {
  const nodes = [...selection.nodeIds].filter((id) => nodeIds.has(id));
  const links = [...selection.linkIds].filter((id) => linkIds.has(id));
  return nodes.length === selection.nodeIds.size && links.length === selection.linkIds.size
    ? selection
    : { nodeIds: new Set(nodes), linkIds: new Set(links) };
};

interface Movable {
  id: string,
  x?: number,
  y?: number,
  fx?: number,
  fy?: number,
}

/**
 * Moves the selected nodes, but the one the reader drags, by the step the drag took, and pins them
 * there as force-graph pins the dragged one. Written onto the nodes the simulation reads, in place.
 */
export const moveAlong = (nodes: ReadonlyArray<Movable>, ids: ReadonlySet<string>, draggedId: string, step: Point): void => {
  for (const node of nodes) {
    if (node.id === draggedId || !ids.has(node.id)) {
      continue;
    }
    node.x = (node.x ?? 0) + step.x;
    node.y = (node.y ?? 0) + step.y;
    node.fx = node.x;
    node.fy = node.y;
  }
};

/** Pins the nodes where they stand, in place. */
export const pinWhereTheyStand = (nodes: ReadonlyArray<Movable>, ids: ReadonlySet<string>): void => {
  for (const node of nodes) {
    if (ids.has(node.id)) {
      node.fx = node.x;
      node.fy = node.y;
    }
  }
};

const HIDDEN_PREFIX = 'column-graph-hidden:';

/** In the browser, as the other view choices of a graph, so they come back on a return to it; storage that throws keeps nothing. */
export const readHiddenIds = (key: string | undefined): Set<string> => {
  if (key === undefined) {
    return new Set();
  }
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(HIDDEN_PREFIX + key) ?? '[]');
    return new Set(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
};

export const writeHiddenIds = (key: string | undefined, ids: ReadonlySet<string>): void => {
  if (key === undefined) {
    return;
  }
  try {
    if (ids.size === 0) {
      localStorage.removeItem(HIDDEN_PREFIX + key);
    } else {
      localStorage.setItem(HIDDEN_PREFIX + key, JSON.stringify([...ids]));
    }
  } catch {
    // A private window may refuse storage: the hidden nodes then last as long as the page.
  }
};

/**
 * The node a details panel shows over `pickedIds`: with several picked, `currentId` when it is one of
 * them and else the first; with fewer, the caller's own `currentId`.
 */
export const previewedNodeId = (pickedIds: ReadonlyArray<string>, currentId: string | null): string | null => {
  if (pickedIds.length < 2) {
    return currentId;
  }
  return currentId !== null && pickedIds.includes(currentId) ? currentId : pickedIds[0];
};

/**
 * What a selection lights while nothing is hovered, as hovering one node does: the selected nodes,
 * their links and their direct neighbours, and a selected link with its two ends. `null` for an
 * empty selection, which lights everything.
 */
export const selectionHighlight = (
  selection: GraphSelection,
  links: ReadonlyArray<{ id: string, source: string, target: string }>,
): { nodeIds: ReadonlySet<string>, linkIds: ReadonlySet<string> } | null => {
  if (selectionSize(selection) === 0) {
    return null;
  }
  const nodeIds = new Set(selection.nodeIds);
  const linkIds = new Set(selection.linkIds);
  for (const { id, source, target } of links) {
    if (selection.nodeIds.has(source) || selection.nodeIds.has(target) || selection.linkIds.has(id)) {
      linkIds.add(id);
      nodeIds.add(source);
      nodeIds.add(target);
    }
  }
  return { nodeIds, linkIds };
};
