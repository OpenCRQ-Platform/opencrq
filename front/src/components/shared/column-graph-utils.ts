import type { Box, Curve, Point } from './column-graph-geometry';
import { boxContains, boxesOverlap, curvePoint } from './column-graph-geometry';

export interface PositionedNode {
  x?: number,
  y?: number,
}

/**
 * One pass pushing apart, along `axis`, two nodes the layout left closer than `gap` on it while
 * sitting within `tolerance` of one another across it. The layout pins one coordinate per column
 * and leaves the other to a repulsion that routinely settles two siblings inside one another's
 * label, and a node carries no size the simulation knows of.
 *
 * Positions are moved in place, so the caller runs this against the array the drawing reads.
 */
export const spreadPeersOnce = (
  nodes: Array<PositionedNode>,
  axis: 'x' | 'y',
  gap: number,
  tolerance: number,
  strength: number,
): void => {
  const across = axis === 'x' ? 'y' : 'x';
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const first = nodes[i];
      const second = nodes[j];
      const offset = (second[axis] ?? 0) - (first[axis] ?? 0);
      const distance = Math.abs(offset);
      if (Math.abs((first[across] ?? 0) - (second[across] ?? 0)) <= tolerance && distance < gap) {
        const push = ((gap - distance) / 2) * strength;
        const direction = offset === 0 ? 1 : Math.sign(offset);
        first[axis] = (first[axis] ?? 0) - direction * push;
        second[axis] = (second[axis] ?? 0) + direction * push;
      }
    }
  }
};

interface PinnableNode extends PositionedNode {
  id: string,
  pinnedY?: number,
  fy?: number,
}

/**
 * Pins each node no link holds under the lowest linked node, one row per such node of a column. The
 * repulsion pushes such a node away for as long as the simulation runs, with nothing to pull it
 * back, and the fitted view then shrinks the whole drawing to keep it in. A node pinned by its
 * caller keeps its place, and a drawing with no link is left to the forces.
 */
export const pinUnlinkedBelow = (nodes: Array<PinnableNode>, linkedIds: ReadonlySet<string>, gap: number): void => {
  const linkedHeights = nodes.filter((node) => linkedIds.has(node.id)).map((node) => node.y ?? 0);
  if (linkedHeights.length === 0) {
    return;
  }
  const bottom = Math.max(...linkedHeights);
  const rowsByColumn = new Map<number, number>();
  const unlinked = nodes.filter((node) => !linkedIds.has(node.id) && node.pinnedY === undefined)
    .sort((a, b) => (a.y ?? 0) - (b.y ?? 0));
  for (const node of unlinked) {
    const column = Math.round(node.x ?? 0);
    const row = (rowsByColumn.get(column) ?? 0) + 1;
    rowsByColumn.set(column, row);
    node.y = bottom + gap * row;
    node.fy = node.y;
  }
};

export const neighbourIndex = (links: ReadonlyArray<{ source: string, target: string }>): ReadonlyMap<string, ReadonlySet<string>> => {
  const index = new Map<string, Set<string>>();
  const add = (from: string, to: string): void => {
    const neighbours = index.get(from) ?? new Set<string>();
    neighbours.add(to);
    index.set(from, neighbours);
  };
  for (const { source, target } of links) {
    add(source, target);
    add(target, source);
  }
  return index;
};

/** Whether a node stays lit while the card of `hoveredId` is open: it, or one of its neighbours. Every node is, with no card open. */
export const isLitBeside = (index: ReadonlyMap<string, ReadonlySet<string>>, hoveredId: string | null, nodeId: string): boolean =>
  hoveredId === null || nodeId === hoveredId || index.get(hoveredId)?.has(nodeId) === true;

export interface CardPlacement {
  left: number,
  top: number,
}

/**
 * Beside the pointer, on its right unless the card would run past the canvas's right edge, and as low
 * as the canvas lets the card stand without leaving it; a card taller than the canvas
 * starts at its top.
 */
export const placeCard = (
  pointer: { x: number, y: number },
  canvas: { width: number, height: number },
  card: { width: number, height: number },
  offset: number,
): CardPlacement => ({
  left: pointer.x + offset + card.width > canvas.width ? Math.max(0, pointer.x - offset - card.width) : pointer.x + offset,
  top: Math.max(0, Math.min(pointer.y + offset, canvas.height - card.height)),
});

/**
 * How far from a node's centre a hit lands, in graph units at `zoom`: its ink, or `minHitPx` screen
 * pixels where the node is drawn smaller than a pointer can aim at.
 */
export const hitReach = (reach: number, minHitPx: number, zoom: number): number => Math.max(reach, minHitPx / zoom);

/**
 * The node under `point`, the nearest when several are: within the square of its reach, so a click
 * on a node's corner lands on the node rather than on a pill or a link painted over it.
 */
export const nearestNodeAt = <T extends PositionedNode>(nodes: ReadonlyArray<T>, point: { x: number, y: number }, reach: (node: T) => number): T | undefined => {
  let nearest: { node: T, distance: number } | undefined;
  for (const node of nodes) {
    const dx = Math.abs((node.x ?? 0) - point.x);
    const dy = Math.abs((node.y ?? 0) - point.y);
    const distance = Math.hypot(dx, dy);
    if (Math.max(dx, dy) <= reach(node) + 2 && (nearest === undefined || distance < nearest.distance)) {
      nearest = { node, distance };
    }
  }
  return nearest?.node;
};

/** The box a caller's overlay painted a node's name in, which a click on the name acts on. */
export interface CaptionBox {
  nodeId: string,
  box: Box,
}

/**
 * The node a click at `point` acts on: the node whose square holds the point, else the node whose
 * painted name does, the last painted first since it lies on top. A name of a big node can cover the
 * square of a small one beside it, so squares come first. A node `isHittable` refuses is passed over.
 */
export const nodeHitAt = <T extends PositionedNode & { id: string }>(
  nodes: ReadonlyArray<T>,
  captions: ReadonlyArray<CaptionBox>,
  point: Point,
  reach: (node: T) => number,
  isHittable: (node: T) => boolean,
): T | undefined => {
  const square = nearestNodeAt(nodes, point, reach);
  if (square !== undefined && isHittable(square)) {
    return square;
  }
  for (const { nodeId, box } of [...captions].reverse()) {
    const named = boxContains(box, point) ? nodes.find((node) => node.id === nodeId) : undefined;
    if (named !== undefined && isHittable(named)) {
      return named;
    }
  }
  return undefined;
};

export interface LoopTag {
  linkId: string,
  box: Box,
}

/** Along the lane, from its middle outwards: the spots a pill moves to when the middle is taken. */
const LANE_SPOTS = [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9];

/**
 * The pill of each lane at its middle, or at the first other spot along it clear of the pills
 * already placed by `gap`: the lanes of a drawing are a few graph units apart, so at a low zoom
 * their pills, whose size is in screen pixels, would stack. A lane with no spot left keeps its middle.
 */
export const placeLoopTags = (
  lanes: ReadonlyArray<{ linkId: string, lane: Curve }>,
  half: { halfWidth: number, halfHeight: number },
  gap: number,
): Array<LoopTag> => {
  const placed: Array<LoopTag> = [];
  const inflated = { halfWidth: half.halfWidth + gap / 2, halfHeight: half.halfHeight + gap / 2 };
  for (const { linkId, lane } of lanes) {
    const boxAt = (t: number): Box => ({ ...curvePoint(lane, t), ...half });
    const free = LANE_SPOTS.map(boxAt).find((box) => !placed.some((other) => boxesOverlap({ ...box, ...inflated }, { ...other.box, ...inflated })));
    placed.push({ linkId, box: free ?? boxAt(0.5) });
  }
  return placed;
};
