import { plural, t } from '@lingui/core/macro';
import { useMemo, useState } from 'react';
import type { DependencyGraphModel, DependencyGraphNode } from '../dependency-graph-utils';
import type { ExpandChoices, ExpansionSnapshot } from '../graph-expand-utils';
import type { FoldState } from '../supporting-asset-folds-utils';
import type { ExpandTarget } from './expand-folded-dialog';
import { expandChoices, foldedAssets, foldedNeighbours, pushExpansion } from '../graph-expand-utils';
import { EMPTY_FOLD_STATE, FOLD_PAGE_SIZE, foldSupportingAssets, isFoldStateEmpty, nextPage, nextPageSize, pickMembers } from '../supporting-asset-folds-utils';
import { getAssetCategoryLabel } from '../../../utils';
import { formatList } from '../../../utils/format-list';
import { getLinkRoleLabel } from '../link-role-labels';

interface FoldExpansionOptions {
  model: DependencyGraphModel | null,
  /** Folds the supporting assets of one type around one carrier by default; off where every asset has to stay drawn. */
  foldsByType: boolean,
  /** Nodes the fold never takes: the centres of a focus, the asset the page is about. */
  exemptIds: ReadonlyArray<string>,
  depth: number,
  onDepthChange: (depth: number) => void,
}

const choicesLine = (choices: ExpandChoices): string => {
  const said = (label: string, count: number): string => t`${label} (${count})`;
  const types = formatList(choices.types.map((choice) => said(getAssetCategoryLabel(choice.key), choice.count)));
  if (choices.roles.length === 0) {
    return types;
  }
  const roles = formatList(choices.roles.map((choice) => said(getLinkRoleLabel(choice.key), choice.count)));
  return t`${types}. Roles: ${roles}`;
};

/**
 * What the reader unfolds of a dependency graph and how to take it back: each expansion is recorded
 * before it changes the folded groups or the depth, and an undo gives back what the last one replaced.
 */
export const useFoldExpansion = ({ model, foldsByType, exemptIds, depth, onDepthChange }: FoldExpansionOptions) => {
  const [fold, setFold] = useState<FoldState>(EMPTY_FOLD_STATE);
  const [history, setHistory] = useState<Array<ExpansionSnapshot>>([]);
  const [bornNear, setBornNear] = useState<ReadonlyMap<string, string>>(new Map());
  const [targetId, setTargetId] = useState<string | null>(null);

  const exemptKey = exemptIds.join('\n');
  const exempted = (): Set<string> => new Set(exemptKey === '' ? [] : exemptKey.split('\n'));

  // eslint-disable-next-line no-restricted-syntax -- the graph hands the drawn model to a simulation that owns its node objects.
  const folded = useMemo(
    () => (model === null || !foldsByType ? model : foldSupportingAssets(model, fold, new Set(exemptKey === '' ? [] : exemptKey.split('\n')))),
    [model, foldsByType, fold, exemptKey],
  );
  // eslint-disable-next-line no-restricted-syntax -- same identity rule as above.
  const drawn = useMemo(
    () => (folded === null || bornNear.size === 0 ? folded : {
      ...folded,
      nodes: folded.nodes.map((node) => {
        const near = bornNear.get(node.id);
        return near === undefined ? node : { ...node, bornNear: near };
      }),
    }),
    [folded, bornNear],
  );

  const neighbours = model === null || folded === null ? new Map<string, Array<string>>() : foldedNeighbours(model, folded);
  const drawsItself = (node: DependencyGraphNode): boolean => node.kind === 'asset' || node.kind === 'primary';
  /** An asset's own fold counts in its `hiddenProviderCount`, the primary assets folded on either side of it do not. */
  const primaryFolds = new Map<string, number>();
  const byId = new Map((folded?.nodes ?? []).map((node) => [node.id, node]));
  for (const link of folded?.links ?? []) {
    const ends = [[link.source, link.target], [link.target, link.source]] as const;
    for (const [nodeId, otherId] of ends) {
      const other = byId.get(otherId);
      if (other?.kind === 'aggregate' && other.primaryFoldSide !== undefined) {
        primaryFolds.set(nodeId, (primaryFolds.get(nodeId) ?? 0) + other.hiddenProviderCount);
      }
    }
  }
  const beyondDepthOf = (node: DependencyGraphNode): number => node.hiddenProviderCount + (primaryFolds.get(node.id) ?? 0);
  const hiddenCounts = new Map((folded?.nodes ?? []).filter(drawsItself).flatMap((node) => {
    const count = (neighbours.get(node.id)?.length ?? 0) + beyondDepthOf(node);
    return count > 0 ? [[node.id, count] as const] : [];
  }));

  const targetOf = (node: DependencyGraphNode): ExpandTarget | null => {
    if (model === null || !drawsItself(node)) {
      return null;
    }
    return { nodeId: node.id, name: node.label, assets: foldedAssets(model, neighbours.get(node.id) ?? [], node.id), beyondDepth: beyondDepthOf(node) };
  };
  const targetNode = folded?.nodes.find((node) => node.id === targetId);
  const target = targetNode === undefined ? null : targetOf(targetNode);

  const change = (next: FoldState, bornFor: ReadonlyArray<string>, near: string): void => {
    setHistory(pushExpansion(history, { fold, depth }));
    setBornNear(new Map([...bornNear, ...bornFor.map((id) => [id, near] as const)]));
    setFold(next);
  };

  /** The assets picked in the expand dialog, at most one page of them: never a whole group at once. */
  const expand = (nodeId: string, assetIds: ReadonlyArray<string>): void => {
    const page = assetIds.slice(0, FOLD_PAGE_SIZE);
    if (page.length > 0) {
      change(pickMembers(fold, page), page, nodeId);
    }
  };

  /** The next page of a group, which the "+ n more" node it leaves behind draws in turn. */
  const expandPage = (groupId: string): void => {
    const group = byId.get(groupId);
    if (group?.kind !== 'group' || group.groupMemberIds === undefined) {
      return;
    }
    const born = group.groupMemberIds.slice(0, nextPageSize(group.groupMemberIds.length));
    change(nextPage(fold, groupId), born, group.groupCarrierId ?? groupId);
  };

  /** One asset drawn next to its group, which keeps the rest. */
  const pickMember = (groupId: string, assetId: string): void => {
    const group = byId.get(groupId);
    if (group?.groupMemberIds?.includes(assetId) !== true) {
      return;
    }
    change(pickMembers(fold, [assetId]), [assetId], group.groupCarrierId ?? groupId);
  };

  /** The group an asset belongs to before anything of it is drawn, which folds it back. */
  const groupOfAsset = (assetId: string): DependencyGraphNode | undefined => {
    if (model === null || !foldsByType || isFoldStateEmpty(fold)) {
      return undefined;
    }
    return foldSupportingAssets(model, EMPTY_FOLD_STATE, exempted()).nodes
      .find((node) => node.kind === 'group' && node.groupMemberIds?.includes(assetId) === true);
  };

  const regroup = (groupId: string): void => {
    const members = new Set(model === null ? [] : foldSupportingAssets(model, EMPTY_FOLD_STATE, exempted()).nodes.find((node) => node.id === groupId)?.groupMemberIds ?? []);
    setHistory(pushExpansion(history, { fold, depth }));
    setFold({
      pages: new Map([...fold.pages].filter(([id]) => id !== groupId)),
      picked: new Set([...fold.picked].filter((id) => !members.has(id))),
    });
  };

  const regroupAll = (): void => {
    setHistory(pushExpansion(history, { fold, depth }));
    setFold(EMPTY_FOLD_STATE);
  };

  const deepen = (next: number): void => {
    if (next === depth) {
      return;
    }
    setHistory(pushExpansion(history, { fold, depth }));
    onDepthChange(next);
  };

  const undo = (): void => {
    const last = history.at(-1);
    if (last === undefined) {
      return;
    }
    setHistory(history.slice(0, -1));
    setFold(last.fold);
    if (last.depth !== depth) {
      onDepthChange(last.depth);
    }
  };

  const nodeHint = (node: DependencyGraphNode): string | null => {
    const hinted = targetOf(node);
    if (hinted === null || (hinted.assets.length === 0 && hinted.beyondDepth === 0)) {
      return null;
    }
    const line = choicesLine(expandChoices(hinted.assets));
    const count = hiddenCounts.get(node.id) ?? 0;
    const notDrawn = plural(count, { one: '# neighbour not drawn', other: '# neighbours not drawn' });
    return hinted.assets.length === 0
      ? t`${notDrawn}. Double-click, or Choose what to expand in its menu.`
      : t`${notDrawn}: ${line}. Double-click, or Choose what to expand in its menu.`;
  };

  return {
    drawn,
    hiddenCounts,
    nodeHint,
    target,
    openExpand: (nodeId: string): void => setTargetId(nodeId),
    closeExpand: (): void => setTargetId(null),
    expand,
    expandPage,
    pickMember,
    groupOfAsset,
    regroup,
    regroupAll,
    deepen,
    undo,
    canUndo: history.length > 0,
    canRegroup: !isFoldStateEmpty(fold),
  };
};
