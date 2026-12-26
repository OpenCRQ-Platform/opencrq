export interface DisjointSets {
  /** The representative of the set `id` belongs to; an id never joined represents itself. */
  find: (id: string) => string,
  /** Joins the two sets; the representative of `keep`'s set represents the result. */
  join: (keep: string, drop: string) => void,
}

export const createDisjointSets = (): DisjointSets => {
  const parent = new Map<string, string>();

  const find: DisjointSets['find'] = (id) => {
    let root = id;
    for (let next = parent.get(root); next !== undefined; next = parent.get(root)) {
      root = next;
    }
    if (root !== id) {
      parent.set(id, root);
    }
    return root;
  };

  const join: DisjointSets['join'] = (keep, drop) => {
    const [keepRoot, dropRoot] = [find(keep), find(drop)];
    if (keepRoot !== dropRoot) {
      parent.set(dropRoot, keepRoot);
    }
  };

  return { find, join };
};
