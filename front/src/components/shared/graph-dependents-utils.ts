export interface DependencyEdge {
  /** The end that depends on `target`, and falls when it fails. */
  source: string,
  target: string,
}

/**
 * How many nodes fall when each one fails: those depending on it, directly or through others, along
 * the edges given. A loop never counts the node itself.
 */
export const dependentCounts = (nodeIds: Iterable<string>, edges: Iterable<DependencyEdge>): Map<string, number> => {
  const dependentsOf = new Map<string, Array<string>>();
  for (const { source, target } of edges) {
    const known = dependentsOf.get(target);
    if (known === undefined) {
      dependentsOf.set(target, [source]);
    } else {
      known.push(source);
    }
  }
  const counts = new Map<string, number>();
  for (const id of nodeIds) {
    const reached = new Set<string>([id]);
    const queue = [id];
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      for (const dependent of dependentsOf.get(next) ?? []) {
        if (!reached.has(dependent)) {
          reached.add(dependent);
          queue.push(dependent);
        }
      }
    }
    counts.set(id, reached.size - 1);
  }
  return counts;
};

/** The data of an entity with the count a size scale reads, for a graph that counts what falls on its own drawing. */
export const withDependentCount = (data: unknown, count: number | undefined): unknown =>
  (count === undefined || typeof data !== 'object' || data === null ? data : { ...data, dependentCount: count });
