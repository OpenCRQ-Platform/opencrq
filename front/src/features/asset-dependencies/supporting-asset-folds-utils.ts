import type { AssetCriticality, PrimaryToPrimaryLinkStrength, SupportToPrimaryLinkRole } from '@app/module/client';
import { compareText, includesFolded } from '@app/utils/text-fold';
import type { ResolvedEntity } from '../../components/shared/graph-entity-types';
import type { DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode, NodeGroup } from './dependency-graph-utils';
import { resolveEntity } from '../../components/shared/graph-entity-types';
import { GROUP_NODE, isTechnicalNode } from '../../components/shared/graph-technical-nodes';
import { criticalityRank, INTERNET_NODE_ID } from './dependency-graph-utils';
import { PRIMARY_ASSET_TYPE, SUPPORTING_ASSET_TYPE } from './asset-entity-types';

/** The entities of one type around one carrier fold into a group from this many. */
export const MIN_FOLDED = 4;

/** What one expansion draws of a group, and the page the "+ n more" node draws next. */
export const FOLD_PAGE_SIZE = 25;

/** The member rows a group's list draws at most: a longer match asks to refine the search. */
export const MEMBER_LIST_LIMIT = 50;

const FOLD_GROUP_PREFIX = 'fold:';

export type FoldSide = 'provider' | 'dependent';

/** What the reader drew of the folded groups: the pages of each, by group id, and the assets drawn alone out of theirs. */
export interface FoldState {
  pages: ReadonlyMap<string, number>,
  picked: ReadonlySet<string>,
}

export const EMPTY_FOLD_STATE: FoldState = { pages: new Map(), picked: new Set() };

/** `typeKey` is a supporting asset's category, any other entity's type. */
export const foldGroupId = (carrierId: string, side: FoldSide, typeKey: string): string =>
  `${FOLD_GROUP_PREFIX}${carrierId}:${side}:${typeKey}`;

export const isFoldGroupId = (id: string): boolean => id.startsWith(FOLD_GROUP_PREFIX);

export const nextPage = (state: FoldState, groupId: string): FoldState => ({
  ...state,
  pages: new Map([...state.pages, [groupId, (state.pages.get(groupId) ?? 0) + 1]]),
});

export const pickMembers = (state: FoldState, ids: ReadonlyArray<string>): FoldState => ({
  ...state,
  picked: new Set([...state.picked, ...ids]),
});

export const isFoldStateEmpty = (state: FoldState): boolean => state.pages.size === 0 && state.picked.size === 0;

const STRENGTH_RANK: Record<PrimaryToPrimaryLinkStrength, number> = { critical: 3, important: 2, minor: 1, unknown: 0 };

/**
 * A node a group can stand for, with what orders it in the group and names its row: a supporting
 * asset's criticality, any other entity's step on its type's ring, the most significant first.
 */
interface Foldable {
  node: DependencyGraphNode,
  key: string,
  group: NodeGroup,
  rank: number,
  row: Pick<MemberRow, 'criticality' | 'ring'>,
}

const ringRank = (entity: ResolvedEntity): number => {
  const steps = entity.type.ring?.steps() ?? [];
  const index = entity.ring === null ? -1 : steps.findIndex((step) => step.value === entity.ring?.value);
  return index === -1 ? steps.length : index;
};

/** A primary asset is never folded: it is what a graph of dependencies is read by. */
const foldable = (node: DependencyGraphNode): Foldable | null => {
  if (node.type === SUPPORTING_ASSET_TYPE && node.asset !== null) {
    const { categoryId, criticality } = node.asset;
    return { node, key: categoryId, group: { by: 'type', categoryId }, rank: criticalityRank(criticality), row: { criticality } };
  }
  const entity = node.type === PRIMARY_ASSET_TYPE || isTechnicalNode(node.type) ? null : resolveEntity(node);
  return entity === null
    ? null
    : { node, key: node.type, group: { by: 'entity', type: node.type }, rank: ringRank(entity), row: { ring: entity.ring?.label ?? null } };
};

/** Then by name, then by id, so a page of a group never depends on the order the payload came in. */
const compareMembers = (first: Foldable, second: Foldable): number =>
  first.rank - second.rank
  || compareText(first.node.label, second.node.label)
  || compareText(first.node.id, second.node.id);

interface Candidate {
  carrierId: string,
  side: FoldSide,
  member: Foldable,
}

/**
 * The entities that hang from one node and nothing else: drawn at the end of a chain, with no
 * neighbour but their carrier (the internet node aside). One that links two nodes holds structure
 * and stays drawn.
 */
const leafCandidates = (model: DependencyGraphModel, exempt: ReadonlySet<string>): Array<Candidate> => {
  const neighbours = new Map<string, Map<string, FoldSide>>();
  const note = (id: string, otherId: string, side: FoldSide): void => {
    if (otherId === INTERNET_NODE_ID) {
      return;
    }
    const known = neighbours.get(id) ?? new Map<string, FoldSide>();
    known.set(otherId, side);
    neighbours.set(id, known);
  };
  for (const link of model.links) {
    note(link.source, link.target, 'dependent');
    note(link.target, link.source, 'provider');
  }
  const byId = new Map(model.nodes.map((node) => [node.id, node]));
  const candidates: Array<Candidate> = [];
  for (const node of model.nodes) {
    const member = foldable(node);
    if (member === null || exempt.has(node.id)) {
      continue;
    }
    const around = neighbours.get(node.id);
    if (around?.size !== 1) {
      continue;
    }
    const [[carrierId, side]] = [...around];
    const carrier = byId.get(carrierId);
    if (carrier !== undefined && (carrier.type === PRIMARY_ASSET_TYPE || carrier.type === SUPPORTING_ASSET_TYPE)) {
      candidates.push({ carrierId, side, member });
    }
  }
  return candidates;
};

const strongest = (
  first: PrimaryToPrimaryLinkStrength | undefined,
  second: PrimaryToPrimaryLinkStrength | undefined,
): PrimaryToPrimaryLinkStrength | undefined => {
  if (first === undefined || second === undefined) {
    return first ?? second;
  }
  return STRENGTH_RANK[first] >= STRENGTH_RANK[second] ? first : second;
};

const mergedRoles = (
  first: Array<SupportToPrimaryLinkRole> | null,
  second: Array<SupportToPrimaryLinkRole> | null,
): Array<SupportToPrimaryLinkRole> | null =>
  (first === null && second === null ? null : [...new Set([...(first ?? []), ...(second ?? [])])].sort());

/**
 * Folds the entities of one type, a supporting asset's category, around one carrier node into one group node, from
 * `MIN_FOLDED` of them, in the order of `compareMembers`. `state` draws pages of a group and single
 * assets out of it: what is left stands in a "+ n more" node of the same id while two or more remain,
 * else is drawn. The group's link to the carrier is one, carrying the strongest strength and every
 * role of the links it stands for. `exempt` nodes are always drawn on their own.
 */
export const foldSupportingAssets = (
  model: DependencyGraphModel,
  state: FoldState,
  exempt: ReadonlySet<string>,
): DependencyGraphModel => {
  const buckets = new Map<string, { carrierId: string, group: NodeGroup, members: Array<Foldable> }>();
  for (const { carrierId, side, member } of leafCandidates(model, exempt)) {
    const id = foldGroupId(carrierId, side, member.key);
    const bucket = buckets.get(id) ?? { carrierId, group: member.group, members: [] };
    bucket.members.push(member);
    buckets.set(id, bucket);
  }

  const groupOf = new Map<string, DependencyGraphNode>();
  const groups: Array<DependencyGraphNode> = [];
  for (const [id, { carrierId, group: shared, members }] of buckets) {
    if (members.length < MIN_FOLDED) {
      continue;
    }
    const ordered = [...members].sort(compareMembers).map(({ node }) => node);
    const drawnByPage = new Set(ordered.slice(0, FOLD_PAGE_SIZE * (state.pages.get(id) ?? 0)).map((node) => node.id));
    const remaining = ordered.filter((node) => !drawnByPage.has(node.id) && !state.picked.has(node.id));
    if (remaining.length < 2) {
      continue;
    }
    const group: DependencyGraphNode = {
      id,
      label: '',
      type: GROUP_NODE,
      memberType: ordered[0].type,
      data: ordered[0].data,
      level: ordered[0].level,
      asset: null,
      hiddenProviderCount: remaining.length,
      group: shared,
      groupMemberIds: remaining.map((node) => node.id),
      groupCarrierId: carrierId,
      groupTotal: ordered.length,
      groupPaged: (state.pages.get(id) ?? 0) > 0,
    };
    groups.push(group);
    for (const node of remaining) {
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
    const id = `fold-link:${source}>${target}:${link.kind}`;
    const known = merged.get(id);
    if (known === undefined) {
      const edge: DependencyGraphEdge = {
        id, source, target, kind: link.kind, roles: link.roles, strength: link.strength, grouped: true, mergedCount: 1,
      };
      merged.set(id, edge);
      links.push(edge);
      continue;
    }
    known.mergedCount = (known.mergedCount ?? 1) + 1;
    known.roles = mergedRoles(known.roles, link.roles);
    known.strength = strongest(known.strength, link.strength);
  }
  return { ...model, nodes: [...model.nodes.filter((node) => !groupOf.has(node.id)), ...groups], links };
};

/** A group once a page of it is drawn: the node left stands for the rest, "+ n more". Assets picked one by one leave the group box itself. */
export const isMoreNode = (node: Pick<DependencyGraphNode, 'type' | 'groupPaged' | 'id'>): boolean =>
  node.type === GROUP_NODE && isFoldGroupId(node.id) && node.groupPaged === true;

/** How many assets the next page of a group draws. */
export const nextPageSize = (remaining: number): number => Math.min(FOLD_PAGE_SIZE, remaining);

export interface MemberRow {
  id: string,
  label: string,
  /** On a supporting asset. */
  criticality?: AssetCriticality,
  /** On any other entity: the step of its type's ring it stands on, `null` without one. */
  ring?: string | null,
}

/**
 * The members of a group `query` matches, in the order of its pages. `more` counts the matches past
 * `limit`, which the list asks the reader to narrow instead of drawing.
 */
export const searchGroupMembers = (
  nodes: ReadonlyArray<DependencyGraphNode>,
  memberIds: ReadonlyArray<string>,
  query: string,
  limit: number = MEMBER_LIST_LIMIT,
): { rows: Array<MemberRow>, more: number, total: number } => {
  const wanted = new Set(memberIds);
  const trimmed = query.trim();
  const matches = nodes
    .flatMap((node): Array<Foldable> => {
      const member = wanted.has(node.id) && (trimmed === '' || includesFolded(node.label, trimmed)) ? foldable(node) : null;
      return member === null ? [] : [member];
    })
    .sort(compareMembers);
  return {
    rows: matches.slice(0, limit).map(({ node, row }) => ({ id: node.id, label: node.label, ...row })),
    more: Math.max(0, matches.length - limit),
    total: matches.length,
  };
};

/** How many of a group's members `fallenIds` holds. */
export const fallenMemberCount = (memberIds: ReadonlyArray<string>, fallenIds: ReadonlySet<string>): number =>
  memberIds.filter((id) => fallenIds.has(id)).length;
