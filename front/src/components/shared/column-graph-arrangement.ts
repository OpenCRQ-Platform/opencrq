import type { MovingNode } from './column-graph-forces';

/** A pinned node's place, in whole graph units, as the server keeps it. */
export interface SavedNodePosition {
  nodeId: string,
  x: number,
  y: number,
}

type ArrangedNode = MovingNode & { id: string };

type LinkEnd = string | { id: string };

/** Graph units between a node placed beside its saved neighbours and their centre, so it never lands on one of them. */
const ARRIVAL_OFFSET = 40;

export const positionsSignature = (positions: ReadonlyArray<SavedNodePosition>): string =>
  positions.map((position) => `${position.nodeId}:${position.x}:${position.y}`).sort().join('|');

/**
 * What the graph saves after a drop: each held node of the drawing where it stands, and the saved
 * place of every node the drawing leaves out at this depth or filter, which a save from a narrower
 * view would otherwise erase for everyone. A node in `releasedIds` was let go of in this view alone,
 * so its saved place is kept too, unless the reader has held it again.
 */
export const arrangementToSave = (
  nodes: ReadonlyArray<ArrangedNode>,
  heldIds: ReadonlySet<string>,
  saved: ReadonlyArray<SavedNodePosition>,
  releasedIds: ReadonlySet<string> = new Set(),
): Array<SavedNodePosition> => {
  const drawnIds = new Set(nodes.map((node) => node.id));
  const held = nodes.filter((node) => heldIds.has(node.id)).map((node) => ({
    nodeId: node.id,
    x: Math.round(node.fx ?? node.x ?? 0),
    y: Math.round(node.fy ?? node.y ?? 0),
  }));
  const keep = (position: SavedNodePosition): boolean => !drawnIds.has(position.nodeId) || (releasedIds.has(position.nodeId) && !heldIds.has(position.nodeId));
  return [...saved.filter(keep), ...held];
};

/**
 * Pins each node of `saved` at its place, among `nodes` or only those of `onlyIds`, and returns their
 * ids. The simulation moves these very objects, so they are changed in place.
 */
export const pinSaved = (
  nodes: ReadonlyArray<ArrangedNode>,
  saved: ReadonlyArray<SavedNodePosition>,
  onlyIds?: ReadonlySet<string>,
): Set<string> => {
  const places = new Map(saved.map((position) => [position.nodeId, position]));
  const pinned = new Set<string>();
  for (const node of nodes) {
    const place = places.get(node.id);
    if (place === undefined || (onlyIds !== undefined && !onlyIds.has(node.id))) {
      continue;
    }
    node.x = place.x;
    node.y = place.y;
    node.fx = place.x;
    node.fy = place.y;
    node.vx = 0;
    node.vy = 0;
    pinned.add(node.id);
  }
  return pinned;
};

/**
 * Starts each node with no saved place beside the saved neighbours it links to, spread around their
 * centre, so a node added since the arrangement was saved appears next to what it depends on rather
 * than at its column. A node with no saved neighbour keeps its start. Changed in place.
 */
export const placeBesideSavedNeighbours = (
  nodes: ReadonlyArray<ArrangedNode>,
  links: ReadonlyArray<{ source: LinkEnd, target: LinkEnd }>,
  pinnedIds: ReadonlySet<string>,
): void => {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const endId = (end: LinkEnd): string => (typeof end === 'string' ? end : end.id);
  const neighbours = new Map<string, Array<ArrangedNode>>();
  for (const link of links) {
    const [source, target] = [endId(link.source), endId(link.target)];
    for (const [from, to] of [[source, target], [target, source]]) {
      const other = byId.get(to);
      if (!pinnedIds.has(from) && other !== undefined && pinnedIds.has(to)) {
        neighbours.set(from, [...(neighbours.get(from) ?? []), other]);
      }
    }
  }
  const arrivalsAt = new Map<string, number>();
  for (const node of nodes) {
    const around = neighbours.get(node.id);
    if (around === undefined) {
      continue;
    }
    const centreX = around.reduce((sum, other) => sum + (other.x ?? 0), 0) / around.length;
    const centreY = around.reduce((sum, other) => sum + (other.y ?? 0), 0) / around.length;
    const key = `${Math.round(centreX)}:${Math.round(centreY)}`;
    const rank = arrivalsAt.get(key) ?? 0;
    arrivalsAt.set(key, rank + 1);
    const angle = rank * 2.399;
    node.x = centreX + Math.cos(angle) * ARRIVAL_OFFSET * (1 + rank / 6);
    node.y = centreY + Math.sin(angle) * ARRIVAL_OFFSET * (1 + rank / 6);
  }
};
