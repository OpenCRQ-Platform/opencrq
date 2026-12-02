import type { GlyphPrimitive } from './column-graph-paint';

/**
 * The nodes a graph engine draws on its own, standing for no entity: a fold of the assets past the
 * depth, a group of nodes folded into one, the internet an exposed asset hangs from.
 */
export const AGGREGATE_NODE = 'aggregate';
export const GROUP_NODE = 'group';
export const INTERNET_NODE = 'internet';
export type GraphTechnicalNodeType = typeof AGGREGATE_NODE | typeof GROUP_NODE | typeof INTERNET_NODE;

/** The links the engine draws to its own nodes: to a fold past the depth, and an exposure to the internet, inferred rather than declared. */
export const BEYOND_DEPTH_LINK = 'beyond_depth';
export const INTERNET_EXPOSURE_LINK = 'internet_exposure';
export type GraphTechnicalLinkType = typeof BEYOND_DEPTH_LINK | typeof INTERNET_EXPOSURE_LINK;

const TECHNICAL_NODES: ReadonlySet<string> = new Set([AGGREGATE_NODE, GROUP_NODE, INTERNET_NODE]);

export const isTechnicalNode = (type: string): type is GraphTechnicalNodeType => TECHNICAL_NODES.has(type);

/* eslint-disable lingui/no-unlocalized-strings -- SVG path data, not copy */
/** Lucide's `layers`, on its own 24x24 box (`lucide-react`, ISC). */
export const LAYERS_GLYPH: ReadonlyArray<GlyphPrimitive> = [
  { shape: 'path', d: 'M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z' },
  { shape: 'path', d: 'M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12' },
  { shape: 'path', d: 'M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17' },
];

/** Lucide's `earth`, distinct from `globe`, which a web application already takes. */
export const EARTH_GLYPH: ReadonlyArray<GlyphPrimitive> = [
  { shape: 'path', d: 'M21.54 15H17a2 2 0 0 0-2 2v4.54' },
  { shape: 'path', d: 'M7 3.34V5a3 3 0 0 0 3 3a2 2 0 0 1 2 2c0 1.1.9 2 2 2a2 2 0 0 0 2-2c0-1.1.9-2 2-2h3.17' },
  { shape: 'path', d: 'M11 21.95V18a2 2 0 0 0-2-2a2 2 0 0 1-2-2v-1a2 2 0 0 0-2-2H2.05' },
  { shape: 'circle', cx: 12, cy: 12, r: 10 },
];
/* eslint-enable lingui/no-unlocalized-strings */
