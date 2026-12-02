interface PathLink {
  id: string,
  source: string,
  target: string,
}

export interface GraphPath {
  nodeIds: ReadonlySet<string>,
  linkIds: ReadonlySet<string>,
}

const distancesFrom = (byNode: ReadonlyMap<string, ReadonlyArray<PathLink>>, startId: string): Map<string, number> => {
  const distance = new Map<string, number>([[startId, 0]]);
  let frontier = [startId];
  while (frontier.length > 0) {
    const next: Array<string> = [];
    for (const nodeId of frontier) {
      for (const link of byNode.get(nodeId) ?? []) {
        const other = link.source === nodeId ? link.target : link.source;
        if (!distance.has(other)) {
          distance.set(other, (distance.get(nodeId) ?? 0) + 1);
          next.push(other);
        }
      }
    }
    frontier = next;
  }
  return distance;
};

/**
 * Every shortest path between two nodes over `links`, whatever their direction: the nodes and links
 * lying on at least one of them, so two routes of the same length are both lit. `null` when the two
 * nodes are not connected.
 */
export const shortestPath = (links: ReadonlyArray<PathLink>, fromId: string, toId: string): GraphPath | null => {
  if (fromId === toId) {
    return { nodeIds: new Set([fromId]), linkIds: new Set() };
  }
  const byNode = new Map<string, Array<PathLink>>();
  for (const link of links) {
    for (const end of [link.source, link.target]) {
      const ofEnd = byNode.get(end);
      if (ofEnd === undefined) {
        byNode.set(end, [link]);
      } else {
        ofEnd.push(link);
      }
    }
  }
  const fromDistance = distancesFrom(byNode, fromId);
  const hops = fromDistance.get(toId);
  if (hops === undefined) {
    return null;
  }
  const toDistance = distancesFrom(byNode, toId);
  const onPath = (id: string): boolean => (fromDistance.get(id) ?? Infinity) + (toDistance.get(id) ?? Infinity) === hops;
  const nodeIds = new Set([...fromDistance.keys()].filter(onPath));
  const linkIds = new Set(links
    .filter(({ source, target }) => nodeIds.has(source) && nodeIds.has(target)
      && Math.abs((fromDistance.get(source) ?? 0) - (fromDistance.get(target) ?? 0)) === 1)
    .map(({ id }) => id));
  return { nodeIds, linkIds };
};
