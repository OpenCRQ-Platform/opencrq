interface MatrixTaxonomy {
  tactics: ReadonlyArray<{ id: string, name: string, order: number }>,
  techniques: ReadonlyArray<{ id: string, parentTechniqueId: string | null }>,
  junctions: ReadonlyArray<{ tacticId: string, techniqueId: string }>,
}

export interface TacticRef {
  id: string,
  name: string,
}

/**
 * The tactics of each technique, in the matrix's order. A sub-technique the taxonomy files under no
 * tactic of its own reads its parent's, which is where the matrix draws it.
 */
export const tacticsByTechnique = (taxonomy: MatrixTaxonomy, techniqueIds: ReadonlyArray<string>): Map<string, Array<TacticRef>> => {
  const tacticById = new Map(taxonomy.tactics.map((tactic) => [tactic.id, tactic]));
  const parentById = new Map(taxonomy.techniques.map((technique) => [technique.id, technique.parentTechniqueId]));
  const tacticIdsOf = Map.groupBy(taxonomy.junctions, (junction) => junction.techniqueId);
  const own = (techniqueId: string) => (tacticIdsOf.get(techniqueId) ?? []).flatMap((junction) => {
    const tactic = tacticById.get(junction.tacticId);
    return tactic === undefined ? [] : [tactic];
  });
  return new Map(techniqueIds.map((techniqueId) => {
    const direct = own(techniqueId);
    const parentId = parentById.get(techniqueId) ?? null;
    const tactics = direct.length === 0 && parentId !== null ? own(parentId) : direct;
    return [techniqueId, [...new Map(tactics.map((tactic) => [tactic.id, tactic])).values()]
      .sort((one, other) => one.order - other.order)
      .map(({ id, name }) => ({ id, name }))];
  }));
};
