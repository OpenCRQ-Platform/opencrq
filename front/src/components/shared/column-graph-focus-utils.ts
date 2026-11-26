import type { Point } from './column-graph-geometry';
import type { RadialSpacing } from './radial-layout-utils';
import { easeInOutCubic, mix } from './column-graph-motion';
import { captionUnit, MAX_LABEL_WIDTH, NAME_PILL_ALLOWANCE } from './column-graph-paint';
import { radialSpacing } from './radial-layout-utils';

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

/** The spacing of a focus: the rings follow the widest node drawn. */
export const focusSpacing = (reaches: ReadonlyArray<number>): RadialSpacing => radialSpacing(Math.max(0, ...reaches));

/**
 * Half the widest name a centre can be drawn with at `zoom`, in graph units. A name keeps its size
 * on screen once zoomed out, so it takes more of the drawing the further the drawing is zoomed out.
 */
export const centreNameHalfWidth = (zoom: number): number => (MAX_LABEL_WIDTH / 2) * captionUnit(zoom, true) + NAME_PILL_ALLOWANCE;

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

/** The design system's chip cuts its label at 250 px: two names this long and the count still fit before it. */
const CHIP_NAME_CHARS = 9;

/** Up to two names, each cut to a fixed length so both stay readable, then how many more there are: "A, B +1". */
export const focusChipText = (names: ReadonlyArray<string>): string => {
  const { shown, more } = focusChipNames(names);
  const cut = shown.map((name) => (name.length > CHIP_NAME_CHARS ? `${name.slice(0, CHIP_NAME_CHARS - 1).trimEnd()}…` : name));
  return more === 0 ? cut.join(', ') : `${cut.join(', ')} +${more}`;
};
