/**
 * The graphs whose arrangement is kept, each drawn about one subject: a scope for the primary asset,
 * the requirements and the interested parties graphs, an asset for its dependencies and its blast radius, a requirement for
 * the primary assets it is about and for its own blast radius.
 */
export const GRAPH_ARRANGEMENT_SURFACES = [
  'primary-assets',
  'requirement-primary-assets',
  'dependencies',
  'blast-radius',
  'requirement-blast-radius',
  'requirements',
  'interested-parties',
] as const;

export type GraphArrangementSurface = typeof GRAPH_ARRANGEMENT_SURFACES[number];

/** Past every graph the app draws, whose depth bounds its size. */
export const MAX_GRAPH_ARRANGEMENT_POSITIONS = 5000;

export const MAX_GRAPH_NODE_ID_LENGTH = 200;

/** Graph units either side of the origin, far past any drawing: a position past it is a bad input, not a layout. */
export const MAX_GRAPH_COORDINATE = 1_000_000;
