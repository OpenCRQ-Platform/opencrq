import type { GraphPayload, GraphPayloadLink, GraphPayloadNode } from '../../graph-payload';
import type { ExpectationType } from '../supporting-assets/constants';
import type { SeverityBand } from './bands';

export const UNIQUE_FINDING_NODE_TYPE = 'unique-finding';
export const AFFECTS_LINK_TYPE = 'affects';

/** The supporting assets one request draws the unique findings of at most. */
export const UNIQUE_FINDING_GRAPH_MAX_ASSETS = 2000;

export interface UniqueFindingNodeData {
  kind: 'cve' | 'technique',
  /** The CVE id, or the technique's ATT&CK id. */
  name: string,
  /** The CVE's title, or the technique's name. */
  title: string | null,
  /** A technique's expectation, `null` on a CVE. */
  expectationType: ExpectationType | null,
  score: number | null,
  band: SeverityBand | null,
  worstScore: number | null,
  affectedAssetCount: number,
  firstSeenAt: Date,
}

export type UniqueFindingGraphNode = GraphPayloadNode<typeof UNIQUE_FINDING_NODE_TYPE, UniqueFindingNodeData>;

/** Runs from the unique finding to a supporting asset one of its applicable findings is on. */
export type AffectsGraphLink = GraphPayloadLink<typeof AFFECTS_LINK_TYPE>;

export type UniqueFindingGraph = GraphPayload<UniqueFindingGraphNode, AffectsGraphLink>;

export const affectsLinkId = (uniqueFindingId: string, supportingAssetId: string): string =>
  `${AFFECTS_LINK_TYPE}:${uniqueFindingId}:${supportingAssetId}`;
