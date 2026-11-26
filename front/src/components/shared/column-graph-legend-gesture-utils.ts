/** What tells a legend row's nodes apart: the types a node belongs to, which may be several. */
export type LegendTypesOf<N> = (node: N) => ReadonlyArray<string>;

/**
 * The ids of the nodes a legend gesture on `types` touches, whichever the gesture (fading, grouping
 * into one node, hiding): every node of one of the types except the centres, which stay drawn on
 * their own, outside any group, neither hidden nor faded by the legend.
 */
export const legendTouchedIds = <N extends { id: string }>(
  nodes: ReadonlyArray<N>,
  typesOf: LegendTypesOf<N>,
  types: ReadonlySet<string>,
  centreIds: ReadonlySet<string>,
): Set<string> => new Set(
  nodes.filter((node) => !centreIds.has(node.id) && typesOf(node).some((type) => types.has(type))).map((node) => node.id),
);

/** What a row counts for `type`: what its gestures would touch, `weightOf` standing for a node that stands for several. */
export const legendTypeCount = <N extends { id: string }>(
  nodes: ReadonlyArray<N>,
  typesOf: LegendTypesOf<N>,
  type: string,
  centreIds: ReadonlySet<string>,
  weightOf: (node: N) => number = () => 1,
): number => nodes
  .filter((node) => !centreIds.has(node.id) && typesOf(node).includes(type))
  .reduce((total, node) => total + weightOf(node), 0);
