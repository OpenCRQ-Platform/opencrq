import type { AssetCategory, AssetRelationKind, PrimaryToPrimaryLinkStrength, SupportToPrimaryLinkRole } from '@app/module/client';
import type { DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode } from './dependency-graph-utils';
import { drawnEdges, isStoredLinkKind } from './dependency-graph-utils';

/** What the legend counts, fades and groups a node by: its class, and a supporting asset's category. */
export type NodeTypeKey = 'primary' | 'internet' | `category:${AssetCategory}`;

const TYPE_GROUP_PREFIX = 'type-group:';

export const categoryTypeKey = (categoryId: AssetCategory): NodeTypeKey => `category:${categoryId}`;

export const typeGroupId = (categoryId: AssetCategory): string => `${TYPE_GROUP_PREFIX}${categoryId}`;

export const isTypeGroupId = (id: string): boolean => id.startsWith(TYPE_GROUP_PREFIX);

/** `null` for a node standing for assets the walk did not draw, which no type describes. */
export const nodeTypeKey = (node: DependencyGraphNode): NodeTypeKey | null => {
  if (node.kind === 'primary') {
    return 'primary';
  }
  if (node.kind === 'internet') {
    return 'internet';
  }
  if (node.kind === 'asset' && node.asset !== null) {
    return categoryTypeKey(node.asset.categoryId);
  }
  if (node.kind === 'group' && node.group?.by === 'type') {
    return categoryTypeKey(node.group.categoryId);
  }
  return null;
};

export interface LegendType {
  key: NodeTypeKey,
  /** The assets of the type, those a group node stands for included. */
  count: number,
  /** A node of the type, which the legend draws its badge from. */
  sample: DependencyGraphNode,
  /** Only a category of supporting assets folds into one node. */
  categoryId: AssetCategory | null,
}

/** Most numerous first, ties in the order the model draws them. */
export const legendTypes = (model: DependencyGraphModel): Array<LegendType> => {
  const types = new Map<NodeTypeKey, LegendType>();
  for (const node of model.nodes) {
    const key = nodeTypeKey(node);
    if (key === null) {
      continue;
    }
    const count = node.kind === 'group' ? node.hiddenProviderCount : 1;
    const known = types.get(key);
    const categoryId = node.asset?.categoryId ?? (node.group?.by === 'type' ? node.group.categoryId : null);
    types.set(key, known === undefined
      ? { key, count, sample: node, categoryId }
      : { ...known, count: known.count + count, sample: known.sample.kind === 'group' ? node : known.sample });
  }
  return [...types.values()].sort((first, second) => second.count - first.count);
};

/**
 * The nodes whose type the reader faded and the drawn edges touching them, in the ids the column
 * graph's `fadedIds` takes.
 */
export const fadedTypeIds = (model: DependencyGraphModel, fadedTypes: ReadonlySet<NodeTypeKey>): Set<string> => {
  const nodes = new Set(model.nodes.flatMap((node) => {
    const key = nodeTypeKey(node);
    return key !== null && fadedTypes.has(key) ? [node.id] : [];
  }));
  const edges = drawnEdges(model).filter((edge) => nodes.has(edge.source) || nodes.has(edge.target)).map((edge) => edge.id);
  return new Set([...nodes, ...edges]);
};

export type LinkKindKey =
  | { by: 'role', role: SupportToPrimaryLinkRole }
  | { by: 'between_supporting' }
  | { by: 'strength', strength: PrimaryToPrimaryLinkStrength }
  | { by: 'relation', kind: AssetRelationKind }
  | { by: 'undeclared' };

export interface LinkKindCount {
  key: LinkKindKey,
  count: number,
}

const linkKindKeyId = (key: LinkKindKey): string => {
  switch (key.by) {
    case 'role': return `role:${key.role}`;
    case 'strength': return `strength:${key.strength}`;
    case 'relation': return `relation:${key.kind}`;
    case 'between_supporting':
    case 'undeclared': return key.by;
  }
};

/**
 * Each drawn link under every kind it carries: a link to a primary asset under each of its roles, a
 * link between primary assets under its strength. Most numerous first.
 */
export const linkKindCounts = (model: DependencyGraphModel): Array<LinkKindCount> => {
  const counts = new Map<string, LinkKindCount>();
  const add = (key: LinkKindKey, count: number): void => {
    const id = linkKindKeyId(key);
    counts.set(id, { key, count: (counts.get(id)?.count ?? 0) + count });
  };
  for (const link of model.links) {
    const weight = link.mergedCount ?? 1;
    if (link.kind === 'internet_exposure') {
      add({ by: 'undeclared' }, weight);
    } else if (link.kind === 'primary_dependency') {
      if (link.strength !== undefined) {
        add({ by: 'strength', strength: link.strength }, weight);
      }
    } else if (link.kind === 'depends_on') {
      if (link.roles === null) {
        add({ by: 'between_supporting' }, weight);
      } else {
        for (const role of link.roles) {
          add({ by: 'role', role }, weight);
        }
      }
    } else if (isStoredLinkKind(link.kind)) {
      add({ by: 'relation', kind: link.kind }, weight);
    }
  }
  return [...counts.values()].sort((first, second) => second.count - first.count);
};

/**
 * Folds every supporting asset of each category in `categories` into one node, "N × type", in the
 * column most of them are drawn in. A category with a single asset drawn stays as it is. The links
 * of the folded assets merge into one per end and per kind, counting the links they stand for, and
 * a link between two assets of one group disappears into it.
 */
export const groupTypes = (model: DependencyGraphModel, categories: ReadonlySet<AssetCategory>): DependencyGraphModel => {
  if (categories.size === 0) {
    return model;
  }
  const members = new Map<AssetCategory, Array<DependencyGraphNode>>();
  for (const node of model.nodes) {
    if (node.kind === 'asset' && node.asset !== null && categories.has(node.asset.categoryId)) {
      members.set(node.asset.categoryId, [...(members.get(node.asset.categoryId) ?? []), node]);
    }
  }
  const groupOf = new Map<string, DependencyGraphNode>();
  const groups: Array<DependencyGraphNode> = [];
  for (const [categoryId, nodes] of members) {
    if (nodes.length < 2) {
      continue;
    }
    const levels = new Map<number, number>();
    for (const node of nodes) {
      levels.set(node.level, (levels.get(node.level) ?? 0) + 1);
    }
    const [[level]] = [...levels].sort((first, second) => second[1] - first[1] || first[0] - second[0]);
    const group: DependencyGraphNode = {
      id: typeGroupId(categoryId),
      label: '',
      kind: 'group',
      level,
      asset: null,
      hiddenProviderCount: nodes.length,
      group: { by: 'type', categoryId },
      groupMemberIds: nodes.map((node) => node.id),
    };
    groups.push(group);
    for (const node of nodes) {
      groupOf.set(node.id, group);
    }
  }
  if (groups.length === 0) {
    return model;
  }

  const endOf = (id: string): string => groupOf.get(id)?.id ?? id;
  const merged = new Map<string, DependencyGraphEdge>();
  const links: Array<DependencyGraphEdge> = [];
  for (const link of model.links) {
    const source = endOf(link.source);
    const target = endOf(link.target);
    if (source === link.source && target === link.target) {
      links.push(link);
      continue;
    }
    if (source === target) {
      continue;
    }
    const id = `type-group-link:${source}>${target}:${link.kind}`;
    const known = merged.get(id);
    if (known === undefined) {
      const edge: DependencyGraphEdge = { id, source, target, kind: link.kind, roles: link.roles, strength: link.strength, grouped: true, mergedCount: 1 };
      merged.set(id, edge);
      links.push(edge);
      continue;
    }
    known.mergedCount = (known.mergedCount ?? 1) + 1;
    known.roles = known.roles === null && link.roles === null ? null : [...new Set([...(known.roles ?? []), ...(link.roles ?? [])])];
  }
  return { ...model, nodes: [...model.nodes.filter((node) => !groupOf.has(node.id)), ...groups], links };
};

/** Counted over the whole scope, not the graph: a primary asset's own graph draws no other's supports. */
const isShared = (node: DependencyGraphNode): boolean => node.kind === 'asset' && (node.asset?.supportedPrimaryAssetCount ?? 0) >= 2;

export const sharedAssetCount = (model: DependencyGraphModel): number => model.nodes.filter(isShared).length;

/**
 * Keeps the supporting assets that serve two primary assets or more, with the primary assets drawn
 * and the links between them: the assets a scope shares at a glance.
 */
export const keepSharedAssets = (model: DependencyGraphModel): DependencyGraphModel => {
  const kept = new Set(model.nodes.filter((node) => isShared(node) || node.kind === 'primary').map((node) => node.id));
  return {
    ...model,
    nodes: model.nodes.filter((node) => kept.has(node.id)),
    links: model.links.filter((link) => kept.has(link.source) && kept.has(link.target)),
    hiddenAssetCount: 0,
  };
};

/** A canvas narrower than this, in pixels, opens with the legend folded, since an open one would hide a share of the drawing. */
export const NARROW_CANVAS_PX = 1000;

const LEGEND_EDGE_OFFSET_PX = 12;

/** Pixels from the canvas's right edge to the left of the link and node panels, which are 300 wide, 16 in and left a gap of 12. */
export const LEGEND_PANEL_CLEARANCE_PX = 328;

/** What the browser stored, or `undefined` when it held nothing usable. */
export const parseStoredLegendCollapsed = (raw: string | null): boolean | undefined => {
  if (raw === 'true') {
    return true;
  }
  return raw === 'false' ? false : undefined;
};

/**
 * The reader's choice where there is one, else folded on a narrow canvas. A canvas not measured yet
 * leaves the legend open.
 */
export const isLegendCollapsed = (stored: boolean | undefined, canvasWidth: number | undefined): boolean =>
  stored ?? (canvasWidth !== undefined && canvasWidth < NARROW_CANVAS_PX);

/** The legend's distance from the canvas's right edge, which a panel opened over that edge pushes it past. */
export const legendRightOffset = (panelOpen: boolean): number => (panelOpen ? LEGEND_PANEL_CLEARANCE_PX : LEGEND_EDGE_OFFSET_PX);
