import type {
  AssetCategory,
  AssetCriticality,
  AssetRelationKind,
  AssetRelationSource,
  DependencyGraphFold,
  DependencyLinkKind,
  PostureBand,
  PrimaryToPrimaryLinkStrength,
  SeverityBand,
  SupportToPrimaryLinkRole,
} from '@app/module/client';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import { compareText } from '@app/utils/text-fold';
import { ASSET_CRITICALITY_VALUES, postureBandForScore, resolveSeverityBand, wholePercent } from '@app/module/client';
import type { GraphRequirement, GraphRiskScenario } from '../risk-scenarios/graph/scenario-graph-utils';
import { fadedAlpha } from '../../components/shared/column-graph-paint';
import { assetNameText } from '../../utils/asset-name-utils';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;

/**
 * The payload as it reaches the client, which is not the service's own return type: nothing on this
 * client deserialises dates, so `firstSeenAt` and `lastSeenAt` arrive as ISO strings.
 */
export type DependencyGraphPayload = RouterOutputs['assetDependencies']['getPrimaryAssetDependencyGraph'];
export type AccessRelationGraphPayload = RouterOutputs['supportingAssets']['getSupportingAssetRelationGraph'];
export type PrimaryToPrimaryLinkGraphPayload = RouterOutputs['assetDependencies']['getPrimaryToPrimaryLinkGraph'];
/** `criticalityLift` comes with the access relation graph alone, which draws each asset's band. */
export type DependencyGraphPayloadAsset = DependencyGraphPayload['assets'][number]
  & Partial<Pick<AccessRelationGraphPayload['assets'][number], 'criticalityLift'>>;

/** What the canvas draws: the chain of business dependencies, or the access relations between identities and devices. */
export type GraphGrammar = 'dependencies' | 'access_relations';

export interface LinkAttackShare {
  outcomeTotal: number,
  transmittedTotal: number,
  share: number,
}

export const formatWholePercent = (fraction: number, locale: string): string => new Intl.NumberFormat(locale, {
  style: 'percent',
  maximumFractionDigits: 0,
}).format(wholePercent(fraction) / 100);

type RelationPayloadLink = AccessRelationGraphPayload['links'][number];

/**
 * Any of the graph payloads: the Targets graph adds the scenario's impact and attack share, and the
 * access relation graph its relations' sources and observation window.
 */
export type DependencyGraphInput = Omit<DependencyGraphPayload, 'assets' | 'links'> & {
  /** `impact` is `null` on an asset reached only through a dependency, which carries no share of the scenario's loss. */
  assets: Array<DependencyGraphPayloadAsset & { impact?: number | null }>,
  links: Array<(DependencyGraphPayload['links'][number] & { attackShare?: LinkAttackShare | null }) | RelationPayloadLink>,
};

export interface RelationFacts {
  sources: Array<AssetRelationSource>,
  firstSeenAt: string,
  lastReportedAt: string,
}

/** The lucide glyph a category is drawn with, on the canvas and in the selection panel alike. */
export type CategoryGlyph =
  | 'server'
  | 'box'
  | 'cloud'
  | 'globe'
  | 'network'
  | 'smartphone'
  | 'cpu'
  | 'user'
  | 'app-window'
  | 'brain'
  | 'git-branch'
  | 'shield-check'
  | 'shapes';

const CATEGORY_GLYPH: Record<AssetCategory, CategoryGlyph> = {
  host: 'server',
  container_workload: 'box',
  cloud_resource: 'cloud',
  web_application: 'globe',
  network_device: 'network',
  mobile_device: 'smartphone',
  iot_ot_device: 'cpu',
  identity: 'user',
  saas_application: 'app-window',
  ai_target: 'brain',
  source_code: 'git-branch',
  security_platform: 'shield-check',
  generic_asset: 'shapes',
};

export const categoryGlyph = (categoryId: AssetCategory): CategoryGlyph => CATEGORY_GLYPH[categoryId];

/**
 * OpenAEV's security domains, which file the same twelve categories: one colour per domain, the glyph
 * telling a domain's categories apart. In the legend's order.
 */
export const ASSET_DOMAINS = ['endpoint', 'cloud', 'web_application', 'network', 'identity', 'artificial_intelligence', 'security_platform', 'to_classify'] as const;
export type AssetDomain = (typeof ASSET_DOMAINS)[number];

const CATEGORY_DOMAIN: Record<AssetCategory, AssetDomain> = {
  host: 'endpoint',
  container_workload: 'endpoint',
  mobile_device: 'endpoint',
  cloud_resource: 'cloud',
  saas_application: 'cloud',
  ai_target: 'artificial_intelligence',
  source_code: 'web_application',
  network_device: 'network',
  iot_ot_device: 'network',
  web_application: 'web_application',
  identity: 'identity',
  security_platform: 'security_platform',
  generic_asset: 'to_classify',
};

/**
 * OpenCRQ's own constants, not tokens. Network and Web application replace OpenAEV's green and
 * orange, which carry severity on this graph, and Identity, which OpenAEV presets no colour for, is
 * OpenCTI's.
 */
 
const DOMAIN_COLOR: Record<AssetDomain, string> = {
  endpoint: '#389cff',
  cloud: '#9999cc',
  artificial_intelligence: '#7c4dff',
  network: '#00bd94',
  web_application: '#ea80fc',
  identity: '#ba88ff',
  security_platform: '#4dd0e1',
  to_classify: '#afb0b6',
};

export const assetDomain = (categoryId: AssetCategory): AssetDomain => CATEGORY_DOMAIN[categoryId];

export const assetDomainColor = (domain: AssetDomain): string => DOMAIN_COLOR[domain];

export const presentDomains = (model: DependencyGraphModel): Array<AssetDomain> => {
  const present = new Set(model.nodes.flatMap((node) => (node.asset === null ? [] : [assetDomain(node.asset.categoryId)])));
  return ASSET_DOMAINS.filter((domain) => present.has(domain));
};

/** Left to right in the row above a supporting asset. */
export type NodePin = { kind: 'crown', band: SeverityBand } | { kind: 'shield', band: PostureBand } | { kind: 'antenna' };

export const nodePins = (asset: DependencyGraphPayloadAsset, impact?: number): Array<NodePin> => {
  const pins: Array<NodePin> = [];
  if (impact !== undefined) {
    pins.push({ kind: 'crown', band: resolveSeverityBand(wholePercent(impact)) });
  }
  if (asset.postureScore !== null) {
    pins.push({ kind: 'shield', band: postureBandForScore(asset.postureScore) });
  }
  if (asset.exposure === 'internet_facing') {
    pins.push({ kind: 'antenna' });
  }
  return pins;
};

export interface FindingPill {
  band: Extract<SeverityBand, 'critical' | 'high'>,
  count: number,
}

/** Stacked top to bottom in this order. */
export const findingPills = (asset: DependencyGraphPayloadAsset): Array<FindingPill> => {
  const pills: Array<FindingPill> = [
    { band: 'critical', count: asset.criticalFindingCount },
    { band: 'high', count: asset.highFindingCount },
  ];
  return pills.filter((pill) => pill.count > 0);
};

/** The design system's own crosswalk, so a ring never disagrees with the chip beside it. */
const CRITICALITY_FEEDBACK_FAMILY: Record<AssetCriticality, string> = {
  very_high: 'error',
  high: 'warning',
  medium: 'alert',
  low: 'success',
  unknown: 'neutral',
};

export const criticalityRingProperty = (criticality: AssetCriticality): string =>
  `--fds-color-feedback-${CRITICALITY_FEEDBACK_FAMILY[criticality]}-primary`;

/** Which side of the selected asset something sits on: what it depends on, or what depends on it. */
export type DependencyDirection = 'provider' | 'dependent';

/** Everything the selection reaches reads at full strength, however far from it. */
export const ringAlpha = (ring: number | undefined): number => (ring === undefined ? fadedAlpha() : 1);

/** The synthetic node every internet-facing asset is drawn as depending on. Not an asset id. */
export const INTERNET_NODE_ID = 'internet-exposure';

/** Prefixed so an aggregate node can never collide with the asset whose providers it stands for. */
export const aggregateNodeId = (assetId: string): string => `aggregate:${assetId}`;

export const PRIMARY_LINK_COLOR_PROPERTY = '--fds-color-filigran-tonic-primary';
export const UNKNOWN_STRENGTH_COLOR_PROPERTY = '--fds-color-feedback-neutral-primary';

/** The ink of a link between primary assets, by strength, as the primary asset graph draws it: an unknown one is also dashed. */
export const PRIMARY_LINK_STRENGTH_ALPHA: Record<PrimaryToPrimaryLinkStrength, number> = {
  critical: 1,
  important: 0.55,
  minor: 0.22,
  unknown: 0.7,
};

export type PrimaryFoldSide = 'provider' | 'dependent';

export const primaryAggregateNodeId = (assetId: string, side: PrimaryFoldSide): string => `aggregate:${side}:${assetId}`;

export type DependencyNodeKind = 'primary' | 'asset' | 'internet' | 'aggregate' | 'group' | 'scenario' | 'requirement';

/** What the assets a group node stands for share: the roles of their links to the anchor, their type, or being primary assets. */
export type NodeGroup = { by: 'role', roles: Array<SupportToPrimaryLinkRole> } | { by: 'type', categoryId: AssetCategory } | { by: 'primary' };

/**
 * `internet_exposure` is inferred from an asset's exposure and `beyond_depth` stands for the links the
 * walk left undrawn, past the depth or past what one asset draws. `primary_dependency` is a stored
 * link between two primary assets, selectable but read only on the canvas, the primary asset's list
 * being where it is edited. `scenario_target` runs from a primary asset to the risk scenario targeting
 * it and `scenario_break` from a requirement to the scenario breaking it, both read only. The other kinds are the stored links the reader can select and act on.
 */
export type DependencyEdgeKind = DependencyLinkKind | AssetRelationKind | 'primary_dependency' | 'internet_exposure' | 'beyond_depth' | 'scenario_target' | 'scenario_break';

export const isScenarioLinkKind = (kind: DependencyEdgeKind): boolean => kind === 'scenario_target' || kind === 'scenario_break';

export const isStoredLinkKind = (kind: DependencyEdgeKind): kind is DependencyLinkKind | AssetRelationKind =>
  kind !== 'internet_exposure' && kind !== 'beyond_depth' && kind !== 'primary_dependency' && !isScenarioLinkKind(kind);

export interface DependencyGraphNode {
  id: string,
  label: string,
  kind: DependencyNodeKind,
  /** The column the node is drawn in, as `layoutColumns` lays it out. */
  level: number,
  /** Only a supporting asset carries one: a primary asset and the internet node are drawn alone. */
  asset: DependencyGraphPayloadAsset | null,
  /** The asset's impact if compromised on the scenario, absent off the Targets graph. */
  impact?: number,
  /**
   * How many of this asset's providers the walk left undrawn. On an aggregate node it is the count
   * of the assets it stands for, and its whole name: a plural, so the view is what resolves it.
   */
  hiddenProviderCount: number,
  /** On an aggregate node alone: a fold past the depth opens one level deeper, a fold past the width does not. */
  foldedBy?: DependencyGraphFold,
  /** On an aggregate node standing for primary assets alone. */
  primaryFoldSide?: PrimaryFoldSide,
  /** On a group node alone, whose `hiddenProviderCount` is the count of the assets it stands for. */
  group?: NodeGroup,
  /** On a group node alone: the ids of the assets it stands for. */
  groupMemberIds?: Array<string>,
  /** On a node an expansion drew: the node it was expanded from, where it first appears. */
  bornNear?: string,
  /** On a scenario node alone. */
  scenario?: GraphRiskScenario,
  /** On a requirement node alone. */
  requirement?: GraphRequirement,
}

export interface DependencyGraphEdge {
  id: string,
  /** The dependent, which the link supports and the arrow points at. */
  source: string,
  /** The provider it depends on, the supporting end. */
  target: string,
  kind: DependencyEdgeKind,
  /** Only a link to a primary asset carries roles. */
  roles: Array<SupportToPrimaryLinkRole> | null,
  /** On a link to a primary asset, absent off the Targets graph. */
  attackShare?: LinkAttackShare,
  /** On an access relation alone. */
  relation?: RelationFacts,
  /** On a link between two primary assets alone. */
  strength?: PrimaryToPrimaryLinkStrength,
  /** Stands for the links of the assets a group node folds, which no panel can show as one. */
  grouped?: boolean,
  /** On a link a type group merged, how many links it stands for. */
  mergedCount?: number,
}

export interface DependencyGraphModel {
  nodes: Array<DependencyGraphNode>,
  links: Array<DependencyGraphEdge>,
  /** The distinct assets the depth left out, which no count carried by a node adds up to. */
  hiddenAssetCount: number,
}

/** What the reader picked on the canvas: an asset, or a drawn edge by its id. */
export interface DependencyGraphSelection {
  kind: 'node' | 'edge',
  id: string,
}

export interface PrimaryAssetHeader {
  id: string,
  name: string,
}

export interface DependencyGraphLabels {
  unnamedAsset: string,
  internet: string,
}

export interface DependencyHighlight {
  id: string,
  label: string,
  criticality: AssetCriticality,
}

/** The three readings the graph's Select menu offers, each over the drawn assets alone. */
export interface DependencyHighlights {
  critical: Array<DependencyHighlight>,
  exposed: Array<DependencyHighlight>,
  unowned: Array<DependencyHighlight>,
}

/** What the critical reading counts: every band above the middle, not the top one alone. */
const CRITICAL_BANDS: ReadonlySet<AssetCriticality> = new Set<AssetCriticality>(['very_high', 'high']);

/**
 * An asset can answer several of the three at once, so the lists overlap by design: each states
 * which assets of the drawing carry that property, not a partition of them.
 */
export const dependencyHighlights = (model: DependencyGraphModel): DependencyHighlights => {
  const critical: Array<DependencyHighlight> = [];
  const exposed: Array<DependencyHighlight> = [];
  const unowned: Array<DependencyHighlight> = [];
  for (const node of model.nodes) {
    const { asset } = node;
    if (node.kind !== 'asset' || asset === null) {
      continue;
    }
    const entry = { id: asset.id, label: node.label, criticality: asset.criticality };
    if (CRITICAL_BANDS.has(asset.criticality)) {
      critical.push(entry);
    }
    if (asset.exposure === 'internet_facing') {
      exposed.push(entry);
    }
    if (asset.ownerName === null) {
      unowned.push(entry);
    }
  }
  return { critical, exposed, unowned };
};

const joinsPrimaryAssets = (link: DependencyGraphEdge, byId: ReadonlyMap<string, DependencyGraphNode>): boolean =>
  link.kind === 'primary_dependency'
  || byId.get(link.source)?.primaryFoldSide !== undefined
  || byId.get(link.target)?.primaryFoldSide !== undefined;

/**
 * The nodes one link away, split by the side they sit on, for the graph's text equivalent. The links
 * between primary assets are left to `primaryNeighbours`.
 */
export const nodeNeighbours = (model: DependencyGraphModel, nodeId: string): {
  providers: Array<DependencyGraphNode>,
  dependents: Array<DependencyGraphNode>,
} => {
  const byId = new Map(model.nodes.map((node) => [node.id, node]));
  const providers: Array<DependencyGraphNode> = [];
  const dependents: Array<DependencyGraphNode> = [];
  for (const link of model.links.filter((candidate) => !isScenarioLinkKind(candidate.kind) && !joinsPrimaryAssets(candidate, byId))) {
    const provider = link.source === nodeId ? byId.get(link.target) : undefined;
    if (provider !== undefined) {
      providers.push(provider);
    }
    const dependent = link.target === nodeId ? byId.get(link.source) : undefined;
    if (dependent !== undefined) {
      dependents.push(dependent);
    }
  }
  return { providers, dependents };
};

/** `strength` is null on an aggregate node, which stands for several links. */
export interface PrimaryNeighbour {
  node: DependencyGraphNode,
  strength: PrimaryToPrimaryLinkStrength | null,
}

export const primaryNeighbours = (model: DependencyGraphModel, nodeId: string): {
  dependsOn: Array<PrimaryNeighbour>,
  dependedOnBy: Array<PrimaryNeighbour>,
} => {
  const byId = new Map(model.nodes.map((node) => [node.id, node]));
  const dependsOn: Array<PrimaryNeighbour> = [];
  const dependedOnBy: Array<PrimaryNeighbour> = [];
  for (const link of model.links.filter((candidate) => joinsPrimaryAssets(candidate, byId))) {
    const strength = link.strength ?? null;
    const provider = link.source === nodeId ? byId.get(link.target) : undefined;
    if (provider !== undefined) {
      dependsOn.push({ node: provider, strength });
    }
    const dependent = link.target === nodeId ? byId.get(link.source) : undefined;
    if (dependent !== undefined) {
      dependedOnBy.push({ node: dependent, strength });
    }
  }
  return { dependsOn, dependedOnBy };
};

const pushInto = <T>(index: Map<string, Array<T>>, key: string, value: T): void => {
  const bucket = index.get(key);
  if (bucket) {
    bucket.push(value);
  } else {
    index.set(key, [value]);
  }
};

export interface ColumnLink {
  source: string,
  target: string,
}

/**
 * The column of every node: one past its furthest dependent, so every link runs left to right. The
 * assets of a mutual dependency are one unit sharing a column, since no order of the two is right,
 * and a longer stored cycle is cut at the link that closes it, in the order the roots reach it. Past
 * the roots, the nodes and links are walked sorted by id, so the same graph gets the same columns
 * whatever order its rows come in.
 */
export const layoutColumns = (
  rootIds: Array<string>,
  givenNodeIds: Array<string>,
  givenLinks: Array<ColumnLink>,
): Map<string, number> => {
  const byText = (first: string, second: string): number => (first < second ? -1 : first > second ? 1 : 0);
  const nodeIds = [...givenNodeIds].sort(byText);
  const links = [...givenLinks].sort((first, second) => byText(first.source, second.source) || byText(first.target, second.target));
  const unitOf = new Map(nodeIds.map((id) => [id, id]));
  const find = (id: string): string => {
    let unit = unitOf.get(id) ?? id;
    while (unit !== (unitOf.get(unit) ?? unit)) {
      unit = unitOf.get(unit) ?? unit;
    }
    return unit;
  };
  const pairs = new Set(links.map((link) => `${link.source}\u0000${link.target}`));
  for (const link of links) {
    if (pairs.has(`${link.target}\u0000${link.source}`)) {
      unitOf.set(find(link.source), find(link.target));
    }
  }

  const next = new Map<string, Set<string>>();
  for (const link of links) {
    const from = find(link.source);
    const to = find(link.target);
    if (from !== to) {
      const bucket = next.get(from) ?? new Set<string>();
      bucket.add(to);
      next.set(from, bucket);
    }
  }

  const onPath = new Set<string>();
  const done = new Set<string>();
  const postOrder: Array<string> = [];
  const closing = new Set<string>();
  const visit = (unit: string): void => {
    onPath.add(unit);
    for (const to of next.get(unit) ?? []) {
      if (onPath.has(to)) {
        closing.add(`${unit}\u0000${to}`);
      } else if (!done.has(to)) {
        visit(to);
      }
    }
    onPath.delete(unit);
    done.add(unit);
    postOrder.push(unit);
  };
  const roots = new Set(rootIds.map(find));
  for (const unit of [...roots, ...nodeIds.map(find)]) {
    if (!done.has(unit)) {
      visit(unit);
    }
  }

  const columns = new Map<string, number>();
  for (const unit of [...postOrder].reverse()) {
    const column = columns.get(unit) ?? (roots.has(unit) ? 0 : 1);
    columns.set(unit, column);
    for (const to of next.get(unit) ?? []) {
      if (!closing.has(`${unit}\u0000${to}`)) {
        columns.set(to, Math.max(columns.get(to) ?? 1, column + 1));
      }
    }
  }
  return new Map(nodeIds.map((id) => [id, columns.get(find(id)) ?? 1]));
};

/** What a graph drawn around one asset shows of it: what it depends on, what depends on it, or both. */
export const GRAPH_DIRECTIONS = ['both', 'providers', 'dependents'] as const;
export type GraphDirection = typeof GRAPH_DIRECTIONS[number];

/** How many links away each node sits from `startId`, walking towards its providers or its dependents. */
const reachedFrom = (links: ReadonlyArray<ColumnLink>, startId: string, towardsProviders: boolean): Map<string, number> => {
  const next = new Map<string, Array<string>>();
  for (const link of links) {
    pushInto(next, towardsProviders ? link.source : link.target, towardsProviders ? link.target : link.source);
  }
  const reached = new Map<string, number>();
  let frontier = [startId];
  for (let distance = 1; frontier.length > 0; distance += 1) {
    const following: Array<string> = [];
    for (const id of frontier) {
      for (const to of next.get(id) ?? []) {
        if (to !== startId && !reached.has(to)) {
          reached.set(to, distance);
          following.push(to);
        }
      }
    }
    frontier = following;
  }
  return reached;
};

/**
 * The side of the anchor every other node sits on. A node a cycle puts on both sits on the nearer
 * one, the provider side when both are as near: a direct dependent stays one, however far round the
 * cycle reaches it again.
 */
export const sidesOfAnchor = (links: ReadonlyArray<ColumnLink>, anchorId: string): Map<string, DependencyDirection> => {
  const providers = reachedFrom(links, anchorId, true);
  const dependents = reachedFrom(links, anchorId, false);
  const sides = new Map<string, DependencyDirection>();
  for (const [id, distance] of providers) {
    sides.set(id, distance <= (dependents.get(id) ?? Number.POSITIVE_INFINITY) ? 'provider' : 'dependent');
  }
  for (const id of dependents.keys()) {
    if (!sides.has(id)) {
      sides.set(id, 'dependent');
    }
  }
  return sides;
};

/**
 * What the anchor reaches on one side within `depth` links, whatever a cycle also puts it on the other,
 * so no kept node hangs from a dropped one. The walk of the other side draws nodes past the depth on
 * this one, round a cycle: they are left out, and so are that side's folds. A fold or the internet
 * node hangs one link past the last level.
 */
export const keepDirection = (model: DependencyGraphModel, anchorId: string, direction: GraphDirection, depth: number): DependencyGraphModel => {
  if (direction === 'both') {
    return model;
  }
  const side: DependencyDirection = direction === 'providers' ? 'provider' : 'dependent';
  const reached = reachedFrom(model.links, anchorId, side === 'provider');
  const keeps = (node: DependencyGraphNode): boolean => {
    const distance = reached.get(node.id);
    if (node.id === anchorId) {
      return true;
    }
    if (distance === undefined || (node.primaryFoldSide !== undefined && node.primaryFoldSide !== side)) {
      return false;
    }
    return distance <= depth || ((node.kind === 'aggregate' || node.kind === 'internet') && distance <= depth + 1);
  };
  const kept = new Set(model.nodes.filter(keeps).map((node) => node.id));
  return {
    ...model,
    nodes: model.nodes.filter((node) => kept.has(node.id)),
    links: model.links.filter((link) => kept.has(link.source) && kept.has(link.target)),
  };
};

/** The links `keeps` accepts, and the nodes still tied to the anchor through them. */
const keepLinks = (model: DependencyGraphModel, anchorId: string, keeps: (link: DependencyGraphEdge) => boolean): DependencyGraphModel => {
  const links = model.links.filter(keeps);
  const kept = new Set([anchorId, ...reachedFrom(links, anchorId, true).keys(), ...reachedFrom(links, anchorId, false).keys()]);
  return {
    ...model,
    nodes: model.nodes.filter((node) => kept.has(node.id)),
    links: links.filter((link) => kept.has(link.source) && kept.has(link.target)),
  };
};

/** The anchor's own links to its supporting assets narrowed to those carrying `role`, and what the dropped ones alone held on the canvas. */
export const keepRole = (model: DependencyGraphModel, anchorId: string, role: SupportToPrimaryLinkRole): DependencyGraphModel =>
  keepLinks(model, anchorId, (link) => link.source !== anchorId || link.roles === null || link.roles.includes(role));

/** The links between primary assets narrowed to the strengths shown, and what the dropped ones alone held on the canvas. */
export const keepStrengths = (model: DependencyGraphModel, anchorId: string, hidden: ReadonlySet<PrimaryToPrimaryLinkStrength>): DependencyGraphModel =>
  (hidden.size === 0 ? model : keepLinks(model, anchorId, (link) => link.strength === undefined || !hidden.has(link.strength)));

/**
 * The nodes and drawn edges of `drawn` that `kept` leaves out, which a graph fading rather than
 * removing what a filter drops paints faded. A group is kept while any member is, and a link a group
 * merges has an id of its own, so it follows its ends alone.
 */
export const fadedIdsOf = (drawn: DependencyGraphModel, kept: DependencyGraphModel): Set<string> => {
  const keptNodeIds = new Set(kept.nodes.map((node) => node.id));
  const keptLinkIds = new Set(kept.links.map((link) => link.id));
  const faded = new Set(drawn.nodes
    .filter((node) => !(node.groupMemberIds ?? [node.id]).some((id) => keptNodeIds.has(id)))
    .map((node) => node.id));
  const isFadedLink = (link: DependencyGraphEdge): boolean =>
    faded.has(link.source) || faded.has(link.target) || (link.grouped !== true && !keptLinkIds.has(link.id));
  for (const edge of drawnEdges(drawn)) {
    if (edge.links.every(isFadedLink)) {
      faded.add(edge.id);
    }
  }
  return faded;
};

/** How many links between primary assets carry each strength, which the strength filter counts. */
export const primaryLinkStrengthCounts = (model: DependencyGraphModel): Record<PrimaryToPrimaryLinkStrength, number> => {
  const counts = { critical: 0, important: 0, minor: 0, unknown: 0 };
  for (const link of model.links) {
    if (link.strength !== undefined) {
      counts[link.strength] += 1;
    }
  }
  return counts;
};

/** More supporting assets than this in one column and they are drawn as groups: a column of 40 names reads as noise. */
export const MAX_COLUMN_ASSETS = 12;

const groupKey = (group: NodeGroup): string => {
  switch (group.by) {
    case 'role': return `role:${group.roles.join('+')}`;
    case 'type': return `type:${group.categoryId}`;
    case 'primary': return 'primary';
  }
};

/**
 * Folds the supporting assets of a column holding more than `MAX_COLUMN_ASSETS` into one group node
 * per role set of their link to the anchor (`byRole`, and only for the assets linked to it) or per
 * type, each group's links merged into one per end. A group of one asset is never drawn, nor a
 * group whose id `expanded` holds: its assets are drawn as they are, as is an asset whose own id it
 * holds, the rest of its group staying folded.
 */
export const groupTallColumns = (
  model: DependencyGraphModel,
  anchorId: string,
  byRole: boolean,
  expanded: ReadonlySet<string>,
): DependencyGraphModel => {
  const anchorRoles = new Map(model.links.flatMap((link) => (link.source === anchorId && link.roles !== null && link.roles.length > 0
    ? [[link.target, [...link.roles].sort()] as const]
    : [])));
  const columns = new Map<string, Array<DependencyGraphNode & { asset: DependencyGraphPayloadAsset }>>();
  for (const node of model.nodes) {
    if (node.kind === 'asset' && node.asset !== null) {
      pushInto(columns, String(node.level), { ...node, asset: node.asset });
    }
  }

  const groupOf = new Map<string, DependencyGraphNode>();
  const groups: Array<DependencyGraphNode> = [];
  for (const [level, nodes] of columns) {
    if (nodes.length <= MAX_COLUMN_ASSETS) {
      continue;
    }
    const buckets = new Map<string, { group: NodeGroup, ids: Array<string> }>();
    for (const node of nodes) {
      if (expanded.has(node.id)) {
        continue;
      }
      const roles = byRole ? anchorRoles.get(node.id) : undefined;
      const group: NodeGroup = roles === undefined ? { by: 'type', categoryId: node.asset.categoryId } : { by: 'role', roles };
      const id = `group:${level}:${groupKey(group)}`;
      const bucket = buckets.get(id) ?? { group, ids: [] };
      bucket.ids.push(node.id);
      buckets.set(id, bucket);
    }
    for (const [id, { group, ids }] of buckets) {
      if (ids.length < 2 || expanded.has(id)) {
        continue;
      }
      const node: DependencyGraphNode = {
        id, label: '', kind: 'group', level: Number(level), asset: null, hiddenProviderCount: ids.length, group, groupMemberIds: ids,
      };
      groups.push(node);
      for (const assetId of ids) {
        groupOf.set(assetId, node);
      }
    }
  }
  if (groups.length === 0) {
    return model;
  }

  const endOf = (id: string): string => groupOf.get(id)?.id ?? id;
  const links: Array<DependencyGraphEdge> = [];
  const merged = new Set<string>();
  for (const link of model.links) {
    const source = endOf(link.source);
    const target = endOf(link.target);
    if (source === link.source && target === link.target) {
      links.push(link);
      continue;
    }
    const id = `group-link:${source}>${target}:${link.kind}`;
    if (source === target || merged.has(id)) {
      continue;
    }
    merged.add(id);
    const group = groupOf.get(link.target)?.group ?? groupOf.get(link.source)?.group;
    links.push({
      id,
      source,
      target,
      kind: link.kind,
      roles: group?.by === 'role' && link.roles !== null ? group.roles : null,
      strength: link.strength,
      grouped: true,
    });
  }
  return { ...model, nodes: [...model.nodes.filter((node) => !groupOf.has(node.id)), ...groups], links };
};

/** The roles the anchor's own links to its supporting assets carry, which the role filter offers. */
export const anchorLinkRoles = (model: DependencyGraphModel, anchorId: string): Array<{ roles: Array<SupportToPrimaryLinkRole> }> =>
  model.links.flatMap((link) => (link.source === anchorId && link.roles !== null ? [{ roles: link.roles }] : []));

/**
 * Dependents in the columns left of the anchor and providers right of it, each side laid out from the
 * anchor alone: a deeper walk on one side moves nothing of the other, and never the anchor across.
 * With one side kept, every node is drawn on that side.
 */
export const anchorColumns = (model: DependencyGraphModel, anchorId: string, direction: GraphDirection = 'both'): DependencyGraphModel => {
  const nearest = sidesOfAnchor(model.links, anchorId);
  const sideOf = (id: string): DependencyDirection | undefined => {
    if (direction === 'both' || !nearest.has(id)) {
      return nearest.get(id);
    }
    return direction === 'providers' ? 'provider' : 'dependent';
  };
  const sideIds = (side: DependencyDirection): Set<string> =>
    new Set([anchorId, ...model.nodes.filter((node) => sideOf(node.id) === side).map((node) => node.id)]);
  const providerIds = sideIds('provider');
  const dependentIds = sideIds('dependent');
  const within = (ids: ReadonlySet<string>): Array<ColumnLink> => model.links.filter((link) => ids.has(link.source) && ids.has(link.target));
  const right = layoutColumns([anchorId], [...providerIds], within(providerIds));
  const left = layoutColumns([anchorId], [...dependentIds], within(dependentIds).map((link) => ({ source: link.target, target: link.source })));
  const anchorLevel = Math.max(0, ...left.values());
  const levelOf = (id: string): number => {
    if (id === anchorId) {
      return anchorLevel;
    }
    return sideOf(id) === 'dependent' ? anchorLevel - (left.get(id) ?? 1) : anchorLevel + (right.get(id) ?? 1);
  };
  return { ...model, nodes: model.nodes.map((node) => ({ ...node, level: levelOf(node.id) })) };
};

/**
 * The payload as the canvas draws it: every asset nothing depends on as a root, which is every
 * primary asset and, on a walk that starts from a supporting asset, whatever the chain above it ends
 * on, one node per supporting asset however many branches and roots reach it, one link per stored link, the internet node every asset whose
 * exposure says it is reachable from it hangs off, and one aggregate node per asset, a primary one
 * included, whose providers the walk left undrawn, standing for them. `primaryLinkGraph` adds the
 * primary assets linked to the first one and their links, and an aggregate node for the primary
 * assets the depth left out past each asset on the last level of a side.
 */
export const buildDependencyGraph = (
  primaryAssets: Array<PrimaryAssetHeader>,
  graph: DependencyGraphInput,
  labels: DependencyGraphLabels,
  grammar: GraphGrammar = 'dependencies',
  primaryLinkGraph?: PrimaryToPrimaryLinkGraphPayload,
): DependencyGraphModel => {
  const foldOf = new Map(graph.truncated.map((row) => [row.assetId, row]));
  const headerIds = new Set(primaryAssets.map((primaryAsset) => primaryAsset.id));
  const headers = [
    ...primaryAssets,
    ...(primaryLinkGraph?.primaryAssets ?? []).filter((primaryAsset) => !headerIds.has(primaryAsset.id)),
  ];

  const nodes: Array<Omit<DependencyGraphNode, 'level'>> = headers.map((primaryAsset) => ({
    id: primaryAsset.id,
    label: primaryAsset.name,
    kind: 'primary',
    asset: null,
    hiddenProviderCount: foldOf.get(primaryAsset.id)?.hiddenProviderCount ?? 0,
  }));
  for (const asset of graph.assets) {
    nodes.push({
      id: asset.id,
      label: assetNameText(asset, labels.unnamedAsset),
      kind: 'asset',
      asset,
      impact: asset.impact ?? undefined,
      hiddenProviderCount: foldOf.get(asset.id)?.hiddenProviderCount ?? 0,
    });
  }

  const links: Array<DependencyGraphEdge> = graph.links.map((link) => ('sources' in link
    ? {
      id: link.id,
      source: link.dependentId,
      target: link.providerId,
      kind: link.kind,
      roles: null,
      relation: { sources: link.sources, firstSeenAt: link.firstSeenAt, lastReportedAt: link.lastReportedAt },
    }
    : {
      id: link.id,
      source: link.dependentId,
      target: link.providerId,
      kind: link.kind,
      roles: link.roles,
      attackShare: link.attackShare ?? undefined,
    }));
  for (const link of primaryLinkGraph?.links ?? []) {
    links.push({ id: link.id, source: link.dependentId, target: link.providerId, kind: 'primary_dependency', roles: null, strength: link.strength });
  }

  for (const folding of [...nodes]) {
    const fold = foldOf.get(folding.id);
    if (fold !== undefined && fold.hiddenProviderCount > 0) {
      const id = aggregateNodeId(folding.id);
      nodes.push({ id, label: '', kind: 'aggregate', asset: null, hiddenProviderCount: fold.hiddenProviderCount, foldedBy: fold.foldedBy });
      links.push({ id, source: folding.id, target: id, kind: 'beyond_depth', roles: null });
    }
  }
  for (const fold of primaryLinkGraph?.truncated ?? []) {
    const id = primaryAggregateNodeId(fold.assetId, fold.side);
    nodes.push({ id, label: '', kind: 'aggregate', asset: null, hiddenProviderCount: fold.hiddenCount, foldedBy: 'depth', primaryFoldSide: fold.side });
    links.push(fold.side === 'provider'
      ? { id, source: fold.assetId, target: id, kind: 'beyond_depth', roles: null }
      : { id, source: id, target: fold.assetId, kind: 'beyond_depth', roles: null });
  }

  // Exposure is a dependency on the internet: the access relations keep it as the asset's antenna alone.
  const exposed = grammar === 'dependencies' ? graph.assets.filter((asset) => asset.exposure === 'internet_facing') : [];
  if (exposed.length > 0) {
    nodes.push({ id: INTERNET_NODE_ID, label: labels.internet, kind: 'internet', asset: null, hiddenProviderCount: 0 });
    for (const asset of exposed) {
      links.push({
        id: `${INTERNET_NODE_ID}:${asset.id}`,
        source: asset.id,
        target: INTERNET_NODE_ID,
        kind: 'internet_exposure',
        roles: null,
      });
    }
  }

  const dependedOn = new Set(links.map((link) => link.target));
  const rootIds = nodes.filter((node) => !dependedOn.has(node.id)).map((node) => node.id);
  const columns = layoutColumns(rootIds, nodes.map((node) => node.id), links);
  return {
    nodes: nodes.map((node) => ({ ...node, level: columns.get(node.id) ?? 1 })),
    links,
    hiddenAssetCount: graph.hiddenAssetCount,
  };
};

/**
 * What the canvas draws for the stored links: one edge per link, except the two opposite links of a
 * mutual dependency of one kind, which are one edge with a head at each end. Each keeps its own id in
 * `links`, since each is deleted on its own.
 */
export interface DrawnEdge {
  /** The smaller of its links' ids, so a refetch returning them in another order keeps a selection. */
  id: string,
  source: string,
  target: string,
  kind: DependencyEdgeKind,
  /** One link, or the two of a mutual dependency, the one the edge takes its id from first. */
  links: Array<DependencyGraphEdge>,
}

export const isMutualEdge = (edge: DrawnEdge): boolean => edge.links.length > 1;

export const isSelectableEdge = (edge: DrawnEdge): boolean =>
  (isStoredLinkKind(edge.kind) || edge.kind === 'primary_dependency') && !edge.links.some((link) => link.grouped === true);

/** Not an access relation: its connector reconciles it. */
export const isDeletableLink = (link: DependencyGraphEdge): boolean =>
  link.grouped !== true && link.relation === undefined && (link.kind === 'primary_dependency' || isStoredLinkKind(link.kind));

/** A mutual edge between primary assets takes the ink of its stronger link. */
export const primaryEdgeAlpha = (edge: DrawnEdge): number =>
  Math.max(...edge.links.map((link) => (link.strength === undefined ? 1 : PRIMARY_LINK_STRENGTH_ALPHA[link.strength])));

export const isUnknownStrengthEdge = (edge: DrawnEdge): boolean => edge.links.every((link) => link.strength === 'unknown');

/**
 * The band a relation gives the asset it ends on, when that band is the asset's own: the lift came
 * from the identity at the arrow's end, and nothing of the asset's own reaches it.
 */
export const edgeLift = (
  nodesById: ReadonlyMap<string, DependencyGraphNode>,
  link: Pick<DependencyGraphEdge, 'source' | 'target'>,
): AssetCriticality | null => {
  const lift = nodesById.get(link.target)?.asset?.criticalityLift;
  return lift !== undefined && lift !== null && lift.fromAssetId === link.source ? lift.criticality : null;
};

/**
 * Whether an edge's head says which way it runs. A truncation link of the access relations stands for
 * neighbours at either end of a relation, so it has none.
 */
export const isDirectedEdge = (edge: Pick<DrawnEdge, 'kind'>, grammar: GraphGrammar): boolean =>
  grammar !== 'access_relations' || edge.kind !== 'beyond_depth';

const MUTUAL_KINDS: ReadonlySet<DependencyEdgeKind> = new Set<DependencyEdgeKind>(['depends_on', 'primary_dependency']);

export const drawnEdges = (model: DependencyGraphModel): Array<DrawnEdge> => {
  const stored = new Map(model.links
    .filter((link) => MUTUAL_KINDS.has(link.kind))
    .map((link) => [`${link.kind}\u0000${link.source}\u0000${link.target}`, link]));
  const merged = new Set<string>();
  const edges: Array<DrawnEdge> = [];
  for (const link of model.links) {
    if (merged.has(link.id)) {
      continue;
    }
    const reverse = MUTUAL_KINDS.has(link.kind) ? stored.get(`${link.kind}\u0000${link.target}\u0000${link.source}`) : undefined;
    const [first, second] = reverse !== undefined && reverse.id < link.id ? [reverse, link] : [link, reverse];
    if (second !== undefined) {
      merged.add(first.id);
      merged.add(second.id);
    }
    edges.push({
      id: first.id,
      source: first.source,
      target: first.target,
      kind: first.kind,
      links: second === undefined ? [first] : [first, second],
    });
  }
  return edges;
};

export interface DependencyFocus {
  nodeRings: Map<string, number>,
  nodeDirections: Map<string, DependencyDirection>,
  linkRings: Map<string, number>,
  linkDirections: Map<string, DependencyDirection>,
}

/**
 * How far every node and link sits from the selected one, and on which side of it. An asset the
 * selection depends on, directly or through others, is a provider even when a cycle also brings it
 * back as a dependent: an outage of the selection never takes down what it relies on. The dependent
 * side still walks through such an asset to the ones beyond it.
 */
export const focusOnNode = (model: { links: ReadonlyArray<ColumnLink & { id: string }> }, selectedId: string): DependencyFocus => {
  const outgoing = new Map<string, Array<ColumnLink & { id: string }>>();
  const incoming = new Map<string, Array<ColumnLink & { id: string }>>();
  for (const link of model.links) {
    pushInto(outgoing, link.source, link);
    pushInto(incoming, link.target, link);
  }

  const nodeRings = new Map<string, number>([[selectedId, 0]]);
  const nodeDirections = new Map<string, DependencyDirection>();
  const linkRings = new Map<string, number>();
  const linkDirections = new Map<string, DependencyDirection>();

  for (const direction of ['provider', 'dependent'] as const) {
    const edgesOf = direction === 'provider' ? outgoing : incoming;
    const seen = new Set([selectedId]);
    let frontier = [selectedId];
    for (let ring = 1; frontier.length > 0; ring += 1) {
      const next: Array<string> = [];
      for (const nodeId of frontier) {
        for (const link of edgesOf.get(nodeId) ?? []) {
          if (!linkRings.has(link.id)) {
            linkRings.set(link.id, ring);
            linkDirections.set(link.id, direction);
          }
          const reached = direction === 'provider' ? link.target : link.source;
          if (seen.has(reached)) {
            continue;
          }
          seen.add(reached);
          next.push(reached);
          if (!nodeRings.has(reached)) {
            nodeRings.set(reached, ring);
            nodeDirections.set(reached, direction);
          }
        }
      }
      frontier = next;
    }
  }

  return { nodeRings, nodeDirections, linkRings, linkDirections };
};

/** The edge and its two ends at full strength, and nothing else reached, so the rest of the graph fades. */
export const focusOnEdge = (edge: DrawnEdge): DependencyFocus => ({
  nodeRings: new Map([[edge.source, 0], [edge.target, 0]]),
  nodeDirections: new Map(),
  linkRings: new Map(edge.links.map((link) => [link.id, 1])),
  linkDirections: new Map(edge.links.map((link) => [link.id, 'provider' as const])),
});

export const drawnEdgeBetween = (edges: Array<DrawnEdge>, one: string, other: string): DrawnEdge | undefined =>
  edges.find((edge) => isSelectableEdge(edge)
    && ((edge.source === one && edge.target === other) || (edge.source === other && edge.target === one)));

export interface StrengthCounts {
  critical: number,
  important: number,
}

/** Upstream is what the node depends on, downstream what depends on it. */
export interface UpDownStrengthCounts {
  upstream: StrengthCounts,
  downstream: StrengthCounts,
}

/**
 * The Critical and Important links ending on a node, either way. A link is counted from its dependent
 * (`source`) to its provider (`target`), and only a link between two primary assets carries a strength.
 */
export const strengthCountsOf = (
  links: ReadonlyArray<{ source: string, target: string, strength?: PrimaryToPrimaryLinkStrength }>,
  nodeId: string,
): UpDownStrengthCounts => {
  const counts: UpDownStrengthCounts = { upstream: { critical: 0, important: 0 }, downstream: { critical: 0, important: 0 } };
  for (const { source, target, strength } of links) {
    const side = source === nodeId ? counts.upstream : target === nodeId ? counts.downstream : null;
    if (side !== null && (strength === 'critical' || strength === 'important')) {
      side[strength] += 1;
    }
  }
  return counts;
};

/** Most severe first, as the criticality bands are declared from the least severe. */
const criticalityRank = (criticality: AssetCriticality): number => -ASSET_CRITICALITY_VALUES.indexOf(criticality);

/** The members of a group a card names: the most critical first, then by name, and how many it leaves out. */
export const mostCriticalMembers = (
  nodes: ReadonlyArray<DependencyGraphNode>,
  memberIds: ReadonlyArray<string>,
  limit: number,
): { shown: Array<DependencyGraphNode>, more: number } => {
  const members = new Set(memberIds);
  const sorted = nodes.filter((node) => members.has(node.id)).sort((first, second) =>
    criticalityRank(first.asset?.criticality ?? 'unknown') - criticalityRank(second.asset?.criticality ?? 'unknown')
    || compareText(first.label, second.label));
  const shown = sorted.slice(0, limit);
  return { shown, more: memberIds.length - shown.length };
};
