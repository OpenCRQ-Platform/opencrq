import type { AssetCategory, AssetRelationKind, PrimaryToPrimaryLinkStrength, SupportToPrimaryLinkRole } from '@app/module/client';
import type { GraphLook } from '../../components/shared/graph-entity-types';
import type { DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode } from './dependency-graph-utils';
import { legendTouchedIds, legendTypeCount } from '../../components/shared/column-graph-legend-gesture-utils';
import { graphEntityType, resolveEntity } from '../../components/shared/graph-entity-types';
import { graphLinkType } from '../../components/shared/graph-link-types';
import { GROUP_NODE, INTERNET_NODE, isTechnicalNode } from '../../components/shared/graph-technical-nodes';
import { drawnEdges, isRelationLinkKind } from './dependency-graph-utils';
import { PRIMARY_ASSET_TYPE, SUPPORTING_ASSET_TYPE } from './asset-entity-types';

/** What the legend counts, fades, groups and hides a node by: its entity type's finer type where it has one, else its type. */
export type NodeTypeKey = string;

const TYPE_GROUP_PREFIX = 'type-group:';

const NO_CENTRES: ReadonlySet<string> = new Set();

export const categoryTypeKey = (categoryId: AssetCategory): NodeTypeKey => `category:${categoryId}`;

export const typeGroupId = (key: NodeTypeKey): string => `${TYPE_GROUP_PREFIX}${key}`;

/** The internet node stands alone, so there is nothing to fold into one node. */
export const isGroupableType = (key: NodeTypeKey): boolean => key !== INTERNET_NODE;

export const isTypeGroupId = (id: string): boolean => id.startsWith(TYPE_GROUP_PREFIX);

const entityKey = (type: string, data: unknown): NodeTypeKey => {
  const resolved = resolveEntity({ type, data });
  return resolved?.subtype?.key ?? type;
};

/** `null` for a node standing for assets the walk did not draw, which no type describes. */
export const nodeTypeKey = (node: DependencyGraphNode): NodeTypeKey | null => {
  if (node.type === INTERNET_NODE) {
    return INTERNET_NODE;
  }
  if (node.type === GROUP_NODE) {
    return node.memberType === undefined ? null : entityKey(node.memberType, node.data);
  }
  return isTechnicalNode(node.type) ? null : entityKey(node.type, node.data);
};

const typeKeysOf = (node: DependencyGraphNode): Array<NodeTypeKey> => {
  const key = nodeTypeKey(node);
  return key === null ? [] : [key];
};

const weightOf = (node: DependencyGraphNode): number => (node.type === GROUP_NODE ? node.hiddenProviderCount : 1);

export interface LegendType {
  key: NodeTypeKey,
  /** The assets of the type, those a group node stands for included, the centres left out. */
  count: number,
  /** A node of the type, which the legend draws its swatch from. */
  sample: DependencyGraphNode,
  /** The look and name its registration gives it, `null` for the internet node, which the engine draws. */
  look: GraphLook | null,
  label: string,
  groupable: boolean,
}

const describeType = (node: DependencyGraphNode): { look: GraphLook | null, label: string } => {
  const type = node.type === GROUP_NODE ? node.memberType : node.type;
  const resolved = type === undefined || isTechnicalNode(type) ? null : resolveEntity({ type, data: node.data });
  return resolved === null ? { look: null, label: '' } : { look: resolved.look, label: resolved.subtype?.label ?? resolved.type.label() };
};

/** Most numerous first, ties in the order the model draws them. A type whose nodes are all centres stays, counted as none. */
export const legendTypes = (model: DependencyGraphModel, centreIds: ReadonlySet<string> = NO_CENTRES): Array<LegendType> => {
  const samples = new Map<NodeTypeKey, DependencyGraphNode>();
  for (const node of model.nodes) {
    const key = nodeTypeKey(node);
    if (key === null) {
      continue;
    }
    const known = samples.get(key);
    samples.set(key, known === undefined || known.type === GROUP_NODE ? node : known);
  }
  return [...samples].map(([key, sample]) => ({
    key,
    count: legendTypeCount(model.nodes, typeKeysOf, key, centreIds, weightOf),
    sample,
    ...describeType(sample),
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
  | { by: 'undeclared' }
  | { by: 'type', type: string };

export interface LinkKindCount {
  key: LinkKindKey,
  count: number,
}

export const linkKindKeyId = (key: LinkKindKey): string => {
  switch (key.by) {
    case 'role': return `role:${key.role}`;
    case 'strength': return `strength:${key.strength}`;
    case 'relation': return `relation:${key.kind}`;
    case 'type': return `type:${key.type}`;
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
  if (isRelationLinkKind(link.kind)) {
    return [{ by: 'relation', kind: link.kind }];
  }
  return graphLinkType(link.kind) === undefined ? [] : [{ by: 'type', type: link.kind }];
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
  const touched = legendTouchedIds(model.nodes.filter((node) => node.type === SUPPORTING_ASSET_TYPE || node.type === PRIMARY_ASSET_TYPE), typeKeysOf, types, centreIds);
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
      type: GROUP_NODE,
      memberType: nodes[0]?.type,
      data: nodes[0]?.data,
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

/**
 * The nodes bearing a value of a facet the reader unchecked, written `type|facet|value`, the centres
 * kept apart, and the drawn edges touching them, in the ids the column graph's `fadedIds` takes.
 */
export const fadedFacetIds = (model: DependencyGraphModel, fadedFacets: ReadonlySet<string>, centreIds: ReadonlySet<string> = NO_CENTRES): Set<string> => {
  if (fadedFacets.size === 0) {
    return new Set();
  }
  const isFaded = (node: DependencyGraphNode): boolean => !centreIds.has(node.id) && !isTechnicalNode(node.type)
    && (graphEntityType(node.type)?.facets ?? []).some((facet) => fadedFacets.has(`${node.type}|${facet.id}|${facet.valueOf(node.data)}`));
  const nodes = new Set(model.nodes.filter(isFaded).map((node) => node.id));
  const edges = drawnEdges(model).filter((edge) => nodes.has(edge.source) || nodes.has(edge.target)).map((edge) => edge.id);
  return new Set([...nodes, ...edges]);
};
