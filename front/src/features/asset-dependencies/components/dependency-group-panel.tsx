import { Button, IconButton } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { X } from 'lucide-react';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import type { DependencyGraphNode } from '../dependency-graph-utils';
import { columnGraphPanel } from '../../../components/shared/column-graph';
import { DebouncedSearchField } from '../../../components/shared/debounced-search-field';
import { getAssetCriticalityLabel } from '../../../utils';
import { fallenMemberCount, MEMBER_LIST_LIMIT, nextPageSize, searchGroupMembers } from '../supporting-asset-folds-utils';
import { DependencyGraphNodeBadge } from './dependency-graph-node-badge';
import { groupNodeName } from './node-group-labels';

// eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS border shorthand, not copy
const SECTION_RULE = '1px solid var(--fds-border-elevation-subtle-soft)';

interface DependencyGroupPanelProps {
  node: DependencyGraphNode,
  /** Every node of the graph before any folding: the members' names and bands come from here. */
  allNodes: ReadonlyArray<DependencyGraphNode>,
  fallenIds?: ReadonlySet<string>,
  /** Draws the next page of the group. */
  onExpandPage: () => void,
  /** Draws one member alone next to the group. */
  onPick: (assetId: string) => void,
  onClose: () => void,
}

const drawTitle = (name: string): string => t`Draw ${name} next to the group`;

/** A group's members as a searchable list: picking one draws that asset alone, the rest staying folded. */
export const DependencyGroupPanel: FunctionComponent<DependencyGroupPanelProps> = ({ node, allNodes, fallenIds, onExpandPage, onPick, onClose }) => {
  const [query, setQuery] = useState('');
  const memberIds = node.groupMemberIds ?? [];
  const { rows, more, total } = searchGroupMembers(allNodes, memberIds, query);
  const title = node.group === undefined ? '' : groupNodeName(node.group, node.hiddenProviderCount, false);
  const pageSize = nextPageSize(node.hiddenProviderCount);
  const fallen = fallenIds === undefined ? 0 : fallenMemberCount(memberIds, fallenIds);
  const memberCount = node.hiddenProviderCount;
  const limit = MEMBER_LIST_LIMIT;

  return (
    <aside
      {...columnGraphPanel}
      aria-label={t`Selected group of assets`}
      className="absolute right-4 top-4 z-10 flex max-h-[calc(100%-2rem-48px)] w-[320px] max-w-[calc(100%-2rem)] flex-col overflow-hidden rounded-md border border-elevation-subtle-soft bg-[var(--fds-bg-elevation-default-layer-1)] shadow-lg @[1100px]:w-[400px]"
    >
      <div className="flex items-start gap-2.5 p-3.5">
        <DependencyGraphNodeBadge node={node} size="md" />
        <span className="min-w-0 flex-1">
          <span className="block break-words txt-category text-default-primary">{title}</span>
          <span className="block txt-sub-content text-default-secondary">
            {fallen > 0 ? t`${fallen} of ${memberCount} fall` : t`Folded in this graph`}
          </span>
        </span>
        <IconButton priority="tertiary" aria-label={t`Close the panel`} icon={<X className="size-4" aria-hidden />} onClick={onClose} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 px-3.5 pb-3" style={{ borderTop: SECTION_RULE, paddingTop: 12 }}>
        <DebouncedSearchField
          aria-label={t`Search the assets of this group`}
          clearLabel={t`Clear the search`}
          placeholder={t`Search an asset`}
          value={query}
          onCommit={setQuery}
        />
        {rows.length === 0 ? (
          <p className="m-0 txt-sub-content text-default-secondary"><Trans>No asset of this group matches.</Trans></p>
        ) : (
          <ul aria-label={t`Assets of this group`} className="m-0 flex min-h-16 list-none flex-col gap-0.5 overflow-y-auto p-0">
            {rows.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  title={drawTitle(row.label)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-[var(--fds-radius-sm)] border-0 bg-transparent px-2 py-1 text-left text-default-primary hover:bg-[var(--fds-bg-elevation-default-layer-2)]"
                  onClick={() => onPick(row.id)}
                >
                  <span className="min-w-0 truncate txt-sub-content">{row.label}</span>
                  <span className="shrink-0 txt-sub-content text-default-secondary">{getAssetCriticalityLabel(row.criticality)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {more > 0 && (
          <p className="m-0 txt-sub-content text-default-secondary">
            {t`Showing the first ${limit} matches, refine your search to narrow them.`}
          </p>
        )}
        {total > 0 && more === 0 && query !== '' && (
          <p className="m-0 txt-sub-content text-default-secondary">{plural(total, { one: '# match', other: '# matches' })}</p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2 px-3.5 pb-3.5 pt-1" style={{ borderTop: SECTION_RULE, paddingTop: 12 }}>
        <Button priority="primary" className="min-w-0 flex-1" onClick={onExpandPage}>
          {plural(pageSize, { one: 'Draw the next # asset', other: 'Draw the next # assets' })}
        </Button>
      </div>
    </aside>
  );
};
