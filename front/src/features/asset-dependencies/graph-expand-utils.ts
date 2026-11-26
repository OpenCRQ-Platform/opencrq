import type { AssetCategory, SupportToPrimaryLinkRole } from '@app/module/client';
import type { DependencyGraphModel } from './dependency-graph-utils';
import type { FoldState } from './supporting-asset-folds-utils';

/** An asset a fold keeps out of the drawing, with what the expand dialog sorts it by. */
export interface FoldedAsset {
  id: string,
  categoryId: AssetCategory,
  /** The roles of its links to the asset it is expanded from, empty where those links carry none. */
  roles: Array<SupportToPrimaryLinkRole>,
}

export interface ExpandChoice<K extends string> {
  key: K,
  count: number,
}

export interface ExpandChoices {
  types: Array<ExpandChoice<AssetCategory>>,
  roles: Array<ExpandChoice<SupportToPrimaryLinkRole>>,
}

/** What one expansion changed, restored as a whole by an undo. */
export interface ExpansionSnapshot {
  fold: FoldState,
  depth: number,
}

/** Undo goes this far back, as OpenCTI's investigations do. */
export const MAX_EXPANSION_HISTORY = 20;

const BUBBLE_CAP = 99;

/** The bubble on a node with neighbours not drawn: "5+", or "99+" past that. */
export const hiddenCountLabel = (count: number): string => (count > BUBBLE_CAP ? `${BUBBLE_CAP}+` : `${count}+`);

/**
 * For each node `drawn` holds, its neighbours in `model` that a group folds, so drawn neither as
 * themselves nor anywhere else. `model` is the graph before the folding, `drawn` after it.
 */
export const foldedNeighbours = (model: DependencyGraphModel, drawn: DependencyGraphModel): Map<string, Array<string>> => {
  const drawnIds = new Set(drawn.nodes.map((node) => node.id));
  const folded = new Set(drawn.nodes.flatMap((node) => node.groupMemberIds ?? []));
  const neighbours = new Map<string, Set<string>>();
  const add = (from: string, to: string): void => {
    if (!drawnIds.has(from) || !folded.has(to)) {
      return;
    }
    const known = neighbours.get(from) ?? new Set<string>();
    known.add(to);
    neighbours.set(from, known);
  };
  for (const link of model.links) {
    add(link.source, link.target);
    add(link.target, link.source);
  }
  return new Map([...neighbours].map(([id, ids]) => [id, [...ids].sort()]));
};

/** The assets of `ids` with their type and the roles of their links to `relatedId`; an id that is not a supporting asset of `model` is left out. */
export const foldedAssets = (model: DependencyGraphModel, ids: ReadonlyArray<string>, relatedId: string): Array<FoldedAsset> => {
  const byId = new Map(model.nodes.map((node) => [node.id, node]));
  return ids.flatMap((id): Array<FoldedAsset> => {
    const asset = byId.get(id)?.asset;
    if (asset === null || asset === undefined) {
      return [];
    }
    const roles = new Set(model.links.flatMap((link) => ((link.source === relatedId && link.target === id) || (link.target === relatedId && link.source === id)
      ? link.roles ?? []
      : [])));
    return [{ id, categoryId: asset.categoryId, roles: [...roles].sort() }];
  });
};

const countBy = <K extends string>(keys: ReadonlyArray<K>): Array<ExpandChoice<K>> => {
  const counts = new Map<K, number>();
  for (const key of keys) {
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([key, count]) => ({ key, count }))
    .sort((first, second) => second.count - first.count || first.key.localeCompare(second.key));
};

/** The types and roles the folded assets carry, most frequent first; an asset with two roles counts under each. */
export const expandChoices = (assets: ReadonlyArray<FoldedAsset>): ExpandChoices => ({
  types: countBy(assets.map((asset) => asset.categoryId)),
  roles: countBy(assets.flatMap((asset) => asset.roles)),
});

/**
 * The assets of a ticked type and, once a role is ticked, carrying one of the ticked roles: no role
 * ticked leaves the roles out of the choice.
 */
export const pickFolded = (
  assets: ReadonlyArray<FoldedAsset>,
  types: ReadonlySet<AssetCategory>,
  roles: ReadonlySet<SupportToPrimaryLinkRole>,
): Array<string> => assets
  .filter((asset) => types.has(asset.categoryId) && (roles.size === 0 || asset.roles.some((role) => roles.has(role))))
  .map((asset) => asset.id);

/** The history with `snapshot` on top, its oldest entries dropped past `MAX_EXPANSION_HISTORY`. */
export const pushExpansion = (history: ReadonlyArray<ExpansionSnapshot>, snapshot: ExpansionSnapshot): Array<ExpansionSnapshot> =>
  [...history, snapshot].slice(-MAX_EXPANSION_HISTORY);
