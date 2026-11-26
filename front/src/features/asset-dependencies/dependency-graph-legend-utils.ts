import type { AssetCategory, AssetRelationKind, PrimaryToPrimaryLinkStrength, SupportToPrimaryLinkRole } from '@app/module/client';
import type { DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode } from './dependency-graph-utils';
import { legendTouchedIds, legendTypeCount } from '../../components/shared/column-graph-legend-gesture-utils';
import { drawnEdges, isStoredLinkKind } from './dependency-graph-utils';

/** What the legend counts, fades, groups and hides a node by: its class, and a supporting asset's category. */
export type NodeTypeKey = 'primary' | 'internet' | 'scenario' | 'requirement' | `category:${AssetCategory}`;

const TYPE_GROUP_PREFIX = 'type-group:';

const NO_CENTRES: ReadonlySet<string> = new Set();

export const categoryTypeKey = (categoryId: AssetCategory): NodeTypeKey => `category:${categoryId}`;

export const typeGroupId = (key: NodeTypeKey): string => `${TYPE_GROUP_PREFIX}${key}`;

/** The internet node stands alone, so there is nothing to fold into one node. */
export const isGroupableType = (key: NodeTypeKey): boolean => key !== 'internet';

export const isTypeGroupId = (id: string): boolean => id.startsWith(TYPE_GROUP_PREFIX);

/** `null` for a node standing for assets the walk did not draw, which no type describes. */
export const nodeTypeKey = (node: DependencyGraphNode): NodeTypeKey | null => {
  if (node.kind === 'primary') {
    return 'primary';
  }
  if (node.kind === 'internet') {
    return 'internet';
  }
  if (node.kind === 'scenario') {
    return 'scenario';
  }
  if (node.kind === 'requirement') {
    return 'requirement';
  }
  if (node.kind === 'asset' && node.asset !== null) {
    return categoryTypeKey(node.asset.categoryId);
  }
  if (node.kind === 'group' && node.group?.by === 'type') {
    return categoryTypeKey(node.group.categoryId);
  }
  if (node.kind === 'group' && node.group?.by === 'primary') {
    return 'primary';
  }
  return null;
};

const typeKeysOf = (node: DependencyGraphNode): Array<NodeTypeKey> => {
  const key = nodeTypeKey(node);
  return key === null ? [] : [key];
};

const weightOf = (node: DependencyGraphNode): number => (node.kind === 'group' ? node.hiddenProviderCount : 1);

export interface LegendType {
  key: NodeTypeKey,
  /** The assets of the type, those a group node stands for included, the centres left out. */
  count: number,
  /** A node of the type, which the legend draws its badge from. */
  sample: DependencyGraphNode,
  /** The category of a supporting asset type, which names it. */
  categoryId: AssetCategory | null,
  groupable: boolean,
}

/** Most numerous first, ties in the order the model draws them. A type whose nodes are all centres stays, counted as none. */
export const legendTypes = (model: DependencyGraphModel, centreIds: ReadonlySet<string> = NO_CENTRES): Array<LegendType> => {
  const samples = new Map<NodeTypeKey, DependencyGraphNode>();
  for (const node of model.nodes) {
    const key = nodeTypeKey(node);
    if (key === null) {
      continue;
    }
    const known = samples.get(key);
    samples.set(key, known === undefined || known.kind === 'group' ? node : known);
  }
  return [...samples].map(([key, sample]) => ({
    key,
    count: legendTypeCount(model.nodes, typeKeysOf, key, centreIds, weightOf),
    sample,
    categoryId: sample.asset?.categoryId ?? (sample.group?.by === 'type' ? sample.group.categoryId : null),
    groupable: isGroupableType(key),
  })).sort((first, second) => second.count - first.count);
};

/**
 * The nodes whose type the reader faded, the centres kept apart, and the drawn edges touching them,
 * in the ids the column graph's `fadedIds` takes.
 */
export const fadedTypeIds = (model: DependencyGraphModel, fadedTypes: ReadonlySet<NodeTypeKey>, centreIds: ReadonlySet<string> = NO_CENTRES): Set<string> => {
  const nodes = legendTouchedIds(model.nodes, typeKeysOf, fadedTypes, centreIds);
  const edges = drawnEdges(model).filter((edge) => nodes.has(edge.source) || nodes.has(edge.target)).map((edge) => edge.id);
  return new Set([...nodes, ...edges]);
};

/** The nodes whose type the reader hid, the centres kept apart. */
export const hiddenTypeIds = (model: DependencyGraphModel, hiddenTypes: ReadonlySet<NodeTypeKey>, centreIds: ReadonlySet<string> = NO_CENTRES): Set<string> =>
  legendTouchedIds(model.nodes, typeKeysOf, hiddenTypes, centreIds);

export type LinkKindKey =
  | { by: 'role', role: SupportToPrimaryLinkRole }
  | { by: 'between_supporting' }
  | { by: 'strength', strength: PrimaryToPrimaryLinkStrength }
  | { by: 'relation', kind: AssetRelationKind }
  | { by: 'scenario' }
  | { by: 'break' }
  | { by: 'undeclared' };

export interface LinkKindCount {
  key: LinkKindKey,
  count: number,
}

export const linkKindKeyId = (key: LinkKindKey): string => {
  switch (key.by) {
    case 'role': return `role:${key.role}`;
    case 'strength': return `strength:${key.strength}`;
    case 'relation': return `relation:${key.kind}`;
    case 'between_supporting':
    case 'scenario':
    case 'break':
    case 'undeclared': return key.by;
  }
};

const linkKindsOf = (link: DependencyGraphModel['links'][number]): Array<LinkKindKey> => {
  if (link.kind === 'internet_exposure') {
    return [{ by: 'undeclared' }];
  }
  if (link.kind === 'scenario_target') {
    return [{ by: 'scenario' }];
  }
  if (link.kind === 'scenario_break') {
    return [{ by: 'break' }];
  }
  if (link.kind === 'primary_dependency') {
    return link.strength === undefined ? [] : [{ by: 'strength', strength: link.strength }];
  }
  if (link.kind === 'depends_on') {
    return link.roles === null ? [{ by: 'between_supporting' }] : link.roles.map((role) => ({ by: 'role', role }));
  }
  return isStoredLinkKind(link.kind) ? [{ by: 'relation', kind: link.kind }] : [];
};

/**
 * Each drawn link under every kind it carries: a link to a primary asset under each of its roles, a
 * link between primary assets under its strength. Most numerous first.
 */
export const linkKindCounts = (model: DependencyGraphModel): Array<LinkKindCount> => {
  const counts = new Map<string, LinkKindCount>();
  for (const link of model.links) {
    const weight = link.mergedCount ?? 1;
    for (const key of linkKindsOf(link)) {
      const id = linkKindKeyId(key);
      counts.set(id, { key, count: (counts.get(id)?.count ?? 0) + weight });
    }
  }
  return [...counts.values()].sort((first, second) => second.count - first.count);
};

/**
 * The links every kind of which the reader faded, a link to a primary asset staying drawn while one
 * of its roles is not, in the ids the column graph's `fadedIds` takes. Their nodes are left as they are.
 */
export const fadedLinkKindIds = (model: DependencyGraphModel, fadedKinds: ReadonlySet<string>): Set<string> => {
  if (fadedKinds.size === 0) {
    return new Set();
  }
  return new Set(model.links
    .filter((link) => {
      const kinds = linkKindsOf(link);
      return kinds.length > 0 && kinds.every((key) => fadedKinds.has(linkKindKeyId(key)));
    })
    .map((link) => link.id));
};

/**
 * Folds every node of each type in `types` into one node, "N × type", in the column most of them
 * are drawn in, but for the centres, which stay drawn on their own. A type with a single node
 * drawn stays as it is. The links of the folded nodes merge into one per end and per kind, counting
 * the links they stand for, and a link between two nodes of one group disappears into it.
 */
export const groupTypes = (model: DependencyGraphModel, types: ReadonlySet<NodeTypeKey>, centreIds: ReadonlySet<string> = NO_CENTRES): DependencyGraphModel => {
  if (types.size === 0) {
    return model;
  }
  const touched = legendTouchedIds(model.nodes.filter((node) => node.kind === 'asset' || node.kind === 'primary'), typeKeysOf, types, centreIds);
  const members = new Map<NodeTypeKey, Array<DependencyGraphNode>>();
  for (const node of model.nodes) {
    const key = nodeTypeKey(node);
    if (key !== null && touched.has(node.id)) {
      members.set(key, [...(members.get(key) ?? []), node]);
    }
  }
  const groupOf = new Map<string, DependencyGraphNode>();
  const groups: Array<DependencyGraphNode> = [];
  for (const [key, nodes] of members) {
    if (nodes.length < 2) {
      continue;
    }
    const levels = new Map<number, number>();
    for (const node of nodes) {
      levels.set(node.level, (levels.get(node.level) ?? 0) + 1);
    }
    const [[level]] = [...levels].sort((first, second) => second[1] - first[1] || first[0] - second[0]);
    const categoryId = nodes[0]?.asset?.categoryId;
    const group: DependencyGraphNode = {
      id: typeGroupId(key),
      label: '',
      kind: 'group',
      level,
      asset: null,
      hiddenProviderCount: nodes.length,
      group: categoryId === undefined ? { by: 'primary' } : { by: 'type', categoryId },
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
