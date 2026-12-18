import { Button, Text } from '@filigran/design-system';
import { plural } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useNavigate } from '@tanstack/react-router';
import type { ReactElement, ReactNode } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { FlawKind } from '../dismissal-vocabulary';
import type { FindingMemberEvent } from '../finding-member-events-utils';
import { AuditLogTable } from '../../../components/shared';
import { AssetName } from '../../../components/shared/asset-name';
import { formatDateMinute } from '../../../utils';
import { describeHistoryRow, HistoryEntryIcon, HistoryTestedOn } from '../../supporting-assets/components/finding-history';
import { historyEntriesOf } from '../finding-member-events-utils';

export const MEMBER_EVENTS_PAGE_SIZE = 100;

interface EventsPage<Event> {
  data: { items: Array<Event>, total: number } | undefined,
  isError: boolean,
  isFetching: boolean,
}

interface FindingMemberEventsProps<Event extends FindingMemberEvent> {
  /** The pages loaded so far, newest first, each `MEMBER_EVENTS_PAGE_SIZE` long. */
  pages: ReadonlyArray<EventsPage<Event>>,
  onShowOlder: () => void,
  kind: FlawKind,
  /** The connector a sync's change is credited to. */
  connectorName: string,
  /** What tells this member apart on its asset, after the asset's name. */
  memberDetail?: (event: Event) => ReactNode,
}

/** Every state change of a unique finding's members, newest first; a row opens the finding it changed. */
export const FindingMemberEvents = <Event extends FindingMemberEvent>({
  pages,
  onShowOlder,
  kind,
  connectorName,
  memberDetail,
}: FindingMemberEventsProps<Event>): ReactElement => {
  const navigate = useNavigate();
  const [first] = pages;
  const loaded = pages.flatMap((page) => page.data?.items ?? []);
  const total = first?.data?.total ?? 0;

  if (first?.data === undefined) {
    return first?.isError === true
      ? <p className="text-default-secondary"><Trans>The history could not be loaded.</Trans></p>
      : <p className="text-default-secondary"><Trans>Loading history…</Trans></p>;
  }
  if (loaded.length === 0) {
    return <p className="text-default-secondary"><Trans>No history yet.</Trans></p>;
  }

  const columns: Array<ColumnDefWithOptionsHeader<Event, unknown>> = [
    {
      id: 'event',
      cell: ({ row }) => {
        const { entry, previous } = historyEntriesOf(row.original);
        const { title, testedAt } = describeHistoryRow(entry, previous, { kind, connectorName, enteredBefore: row.original.enteredBefore });
        return (
          <div className="flex items-center gap-4">
            <HistoryEntryIcon state={entry.state} isFirst={previous === null} />
            <span className="flex min-w-0 grow flex-col gap-0.5">
              <span>{title}</span>
              <Text as="span" variant="content-compact" className="flex items-center gap-2 text-default-secondary">
                <AssetName name={row.original.assetName} derivedName={row.original.assetDerivedName} />
                {memberDetail?.(row.original)}
                <HistoryTestedOn testedAt={testedAt} />
              </Text>
            </span>
          </div>
        );
      },
    },
    {
      id: 'at',
      cell: ({ row }) => <Text variant="content-compact" className="whitespace-nowrap text-right text-default-secondary">{formatDateMinute(row.original.stateChangedAt)}</Text>,
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <AuditLogTable
        data={loaded}
        columns={columns}
        title={<Trans>Events</Trans>}
        headerActions={(
          <Text as="span" variant="content-compact" className="text-default-secondary">
            {plural(total, { one: '# event', other: '# events' })}
          </Text>
        )}
        onClickRow={(row) => {
          void navigate({
            from: '/$tenantId/{-$organizationId}',
            to: 'findings/$evidenceId',
            params: { evidenceId: row.original.evidenceId },
          });
        }}
      />
      {loaded.length < total && (
        <div className="flex justify-center">
          <Button
            priority="secondary"
            disabled={pages.some((page) => page.isFetching)}
            onClick={onShowOlder}
          >
            <Trans>Show older events</Trans>
          </Button>
        </div>
      )}
    </div>
  );
};
