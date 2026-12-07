import { Button, Chip, Text } from '@filigran/design-system';
import { plural } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { ExpectationType } from '@app/module/client';
import { useNavigate } from '@tanstack/react-router';
import { useQueries } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { UniqueTechniqueEvent } from '../unique-technique-reading-utils';
import { AuditLogTable } from '../../../components/shared';
import { AssetName } from '../../../components/shared/asset-name';
import { useTRPC } from '../../../lib';
import { formatDateMinute } from '../../../utils';
import { describeHistoryRow, HistoryEntryIcon, HistoryTestedOn } from '../../supporting-assets/components/finding-history';
import { historyEntriesOf } from '../unique-technique-reading-utils';

const EVENTS_PAGE_SIZE = 100;

const EventRow: FunctionComponent<{ event: UniqueTechniqueEvent, connectorName: string }> = ({ event, connectorName }) => {
  const { entry, previous } = historyEntriesOf(event);
  const { title, testedAt } = describeHistoryRow(entry, previous, { kind: 'technique', connectorName });
  return (
    <div className="flex items-center gap-4">
      <HistoryEntryIcon state={entry.state} isFirst={previous === null} />
      <span className="flex min-w-0 grow flex-col gap-0.5">
        <span>{title}</span>
        <Text as="span" variant="content-compact" className="flex items-center gap-2 text-default-secondary">
          <AssetName name={event.assetName} derivedName={event.assetDerivedName} />
          {event.securityPlatformType !== null && <Chip label={event.securityPlatformType} />}
          <HistoryTestedOn testedAt={testedAt} />
        </Text>
      </span>
    </div>
  );
};

interface UniqueTechniqueEventsProps {
  externalId: string,
  expectationType: ExpectationType,
  organizationId: string | null,
  /** The connector a sync's change is credited to. */
  connectorName: string,
}

/** Every state change of the expectation's findings, newest first; a row opens the finding it changed. */
export const UniqueTechniqueEvents: FunctionComponent<UniqueTechniqueEventsProps> = ({ externalId, expectationType, organizationId, connectorName }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const [pageCount, setPageCount] = useState(1);
  const pages = useQueries({
    queries: Array.from({ length: pageCount }, (_, index) => trpc.findingScore.listUniqueTechniqueEvents.queryOptions({
      externalId,
      expectationType,
      organizationId,
      page: index + 1,
      limit: EVENTS_PAGE_SIZE,
    })),
  });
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

  const columns: Array<ColumnDefWithOptionsHeader<UniqueTechniqueEvent, unknown>> = [
    { id: 'event', cell: ({ row }) => <EventRow event={row.original} connectorName={connectorName} /> },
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
            onClick={() => setPageCount((count) => count + 1)}
          >
            <Trans>Show older events</Trans>
          </Button>
        </div>
      )}
    </div>
  );
};
