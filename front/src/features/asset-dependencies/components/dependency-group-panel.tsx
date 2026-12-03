import { Button, IconButton, Text } from '@filigran/design-system';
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
import { OVER_CANVAS_PANEL_CLASS } from './graph-panel-placement';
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
      className={`${OVER_CANVAS_PANEL_CLASS} overflow-hidden`}
    >
      <div className="flex items-start gap-2.5 p-3.5">
        <DependencyGraphNodeBadge node={node} size="md" />
        <span className="min-w-0 flex-1">
          <Text as="span" variant="title-xs" className="block break-words text-default-primary">{title}</Text>
          <Text as="span" variant="content-compact" className="block text-default-secondary">
            {fallen > 0 ? t`${fallen} of ${memberCount} fall` : t`Folded in this graph`}
          </Text>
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
          <Text variant="content-compact" className="m-0 text-default-secondary"><Trans>No asset of this group matches.</Trans></Text>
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
                  <Text as="span" variant="content-compact" className="min-w-0 truncate">{row.label}</Text>
                  <Text as="span" variant="content-compact" className="shrink-0 text-default-secondary">{row.criticality === undefined ? row.ring : getAssetCriticalityLabel(row.criticality)}</Text>
                </button>
              </li>
            ))}
          </ul>
        )}
        {more > 0 && (
          <Text variant="content-compact" className="m-0 text-default-secondary">
            {t`Showing the first ${limit} matches, refine your search to narrow them.`}
          </Text>
        )}
        {total > 0 && more === 0 && query !== '' && (
          <Text variant="content-compact" className="m-0 text-default-secondary">{plural(total, { one: '# match', other: '# matches' })}</Text>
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
