import type { Point } from './column-graph-geometry';
import { easeInOutCubic, mix } from './column-graph-motion';

/** The fields of a force-graph node that place and pin it. */
interface PlacedNode {
  id: string,
  x?: number,
  y?: number,
  vx?: number,
  vy?: number,
  fx?: number,
  fy?: number,
}

/** A node as drawn before a focus: where it stood and whether it was pinned there. */
export interface NodeMemory {
  x: number | undefined,
  y: number | undefined,
  fx: number | undefined,
  fy: number | undefined,
}

export const rememberNodes = (nodes: ReadonlyArray<PlacedNode>): Map<string, NodeMemory> =>
  new Map(nodes.map((node) => [node.id, { x: node.x, y: node.y, fx: node.fx, fy: node.fy }]));

/** Puts every remembered node back exactly as it was, in place: the simulation moves these very objects. */
export const recallNodes = (nodes: ReadonlyArray<PlacedNode>, memory: ReadonlyMap<string, NodeMemory>): void => {
  for (const node of nodes) {
    const was = memory.get(node.id);
    if (was !== undefined) {
      node.x = was.x;
      node.y = was.y;
      node.fx = was.fx;
      node.fy = was.fy;
      node.vx = 0;
      node.vy = 0;
    }
  }
};

export interface NodeMove {
  node: PlacedNode,
  from: Point,
  to: Point,
}

/** Puts each node `progress` of the way, eased, and pins it there, so the forces leave it where the glide puts it. */
export const glideAlong = (moves: ReadonlyArray<NodeMove>, progress: number): void => {
  const eased = easeInOutCubic(progress);
  for (const { node, from, to } of moves) {
    node.x = mix(from.x, to.x, eased);
    node.y = mix(from.y, to.y, eased);
    node.fx = node.x;
    node.fy = node.y;
    node.vx = 0;
    node.vy = 0;
  }
};

/** Graph units between two rings of a focus, before the crowding of a ring widens it. */
const FOCUS_RING_GAP = 190;
/** Along a ring, between two neighbours, at least: a node and a short name beside it. */
const FOCUS_MIN_ARC = 80;
const FOCUS_MAX_ARC = 140;
const FOCUS_MAX_RING_GAP = 380;

/** The spacing of a focus: the arc a node and its name need along a ring follows the tallest node drawn. */
export const focusSpacing = (halfHeights: ReadonlyArray<number>): { ringGap: number, minArc: number, maxRingGap: number } => ({
  ringGap: FOCUS_RING_GAP,
  minArc: Math.min(FOCUS_MAX_ARC, Math.max(FOCUS_MIN_ARC, 2 * Math.max(0, ...halfHeights))),
  maxRingGap: FOCUS_MAX_RING_GAP,
});

/** The nodes no link reaches from a centre and the links between them, which a focus draws faded. */
export const focusFadedIds = (
  unreachableIds: ReadonlyArray<string>,
  links: ReadonlyArray<{ id: string, source: string, target: string }>,
): Set<string> => {
  const unreachable = new Set(unreachableIds);
  return new Set([
    ...unreachableIds,
    ...links.filter((link) => unreachable.has(link.source) || unreachable.has(link.target)).map((link) => link.id),
  ]);
};

/** The names a chip shows of the centres, in order, and how many more it leaves to its tooltip. */
export const focusChipNames = (names: ReadonlyArray<string>, shown = 2): { shown: Array<string>, more: number } => ({
  shown: names.slice(0, shown),
  more: Math.max(0, names.length - shown),
});
