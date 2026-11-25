import { plural, t } from '@lingui/core/macro';
import { useMemo, useState } from 'react';
import type { DependencyGraphModel, DependencyGraphNode } from '../dependency-graph-utils';
import type { ExpandChoices, ExpansionSnapshot } from '../graph-expand-utils';
import type { ExpandTarget } from './expand-folded-dialog';
import { groupTallColumns } from '../dependency-graph-utils';
import { expandChoices, foldedAssets, foldedNeighbours, pushExpansion } from '../graph-expand-utils';
import { getAssetCategoryLabel } from '../../../utils';
import { formatList } from '../../../utils/format-list';
import { getLinkRoleLabel } from '../link-role-labels';
import { nodeGroupLabel } from './node-group-labels';

export interface FoldGrouping {
  anchorId: string,
  byRole: boolean,
  /** The groups drawn in full, by id, and the assets drawn out of their group, by their own. */
  expanded: ReadonlySet<string>,
  onExpandedChange: (expanded: ReadonlySet<string>) => void,
}

interface FoldExpansionOptions {
  model: DependencyGraphModel | null,
  grouping: FoldGrouping | undefined,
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
 * What the reader unfolds of a dependency graph and how to take it back: the groups and depth of
 * `grouping` and `depth` stay the caller's, each expansion here is recorded before it changes them,
 * and an undo hands the caller back what the last one replaced.
 */
export const useFoldExpansion = ({ model, grouping, depth, onDepthChange }: FoldExpansionOptions) => {
  const [history, setHistory] = useState<Array<ExpansionSnapshot>>([]);
  const [bornNear, setBornNear] = useState<ReadonlyMap<string, string>>(new Map());
  const [targetId, setTargetId] = useState<string | null>(null);

  // eslint-disable-next-line no-restricted-syntax -- the graph hands the drawn model to a simulation that owns its node objects.
  const folded = useMemo(
    () => (model === null || grouping === undefined ? model : groupTallColumns(model, grouping.anchorId, grouping.byRole, grouping.expanded)),
    [model, grouping],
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
    if (model === null) {
      return null;
    }
    if (node.kind === 'group' && grouping !== undefined && node.group !== undefined) {
      return { nodeId: node.id, name: nodeGroupLabel(node.group), assets: foldedAssets(model, node.groupMemberIds ?? [], grouping.anchorId), beyondDepth: 0 };
    }
    if (!drawsItself(node)) {
      return null;
    }
    return { nodeId: node.id, name: node.label, assets: foldedAssets(model, neighbours.get(node.id) ?? [], node.id), beyondDepth: beyondDepthOf(node) };
  };
  const targetNode = folded?.nodes.find((node) => node.id === targetId);
  const target = targetNode === undefined ? null : targetOf(targetNode);

  const record = (): void => setHistory(pushExpansion(history, { expanded: grouping?.expanded ?? new Set(), depth }));

  const expand = (nodeId: string, assetIds: ReadonlyArray<string>): void => {
    if (grouping === undefined || assetIds.length === 0) {
      return;
    }
    record();
    setBornNear(new Map([...bornNear, ...assetIds.map((id) => [id, nodeId] as const)]));
    grouping.onExpandedChange(new Set([...grouping.expanded, ...assetIds]));
  };

  /** A whole group at once, for a selection made outside the canvas that has to land on a drawn node. */
  const expandGroup = (groupId: string): void => {
    if (grouping === undefined || grouping.expanded.has(groupId)) {
      return;
    }
    record();
    grouping.onExpandedChange(new Set([...grouping.expanded, groupId]));
  };

  const deepen = (next: number): void => {
    if (next === depth) {
      return;
    }
    record();
    onDepthChange(next);
  };

  const undo = (): void => {
    const last = history.at(-1);
    if (last === undefined) {
      return;
    }
    setHistory(history.slice(0, -1));
    grouping?.onExpandedChange(last.expanded);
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
    if (node.kind === 'group') {
      return line;
    }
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
    expandGroup,
    deepen,
    undo,
    canUndo: history.length > 0,
  };
};
