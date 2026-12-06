import { Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement, ReactNode } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { ThirdPartyCtemCase, ThirdPartyEndpoint } from './third-party-types';
import { SectionCard } from '../../../components/shared';
import { AssetName } from '../../../components/shared/asset-name';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { GapIcon } from '../../../components/ui/gap-icon';
import { useTRPC } from '../../../lib';
import { formatDate } from '../../../utils';
import { SourceLink } from '../../integrations/components/source-link';
import { CTEM_CASES_STALE_TIME_MS } from '../third-parties-utils';

const caseStateLabel = (state: string): string => {
  switch (state) {
    case 'new':
      return t({ message: 'New', context: 'XTM One CTEM case state' });
    case 'analyzing':
      return t({ message: 'Analyzing', context: 'XTM One CTEM case state' });
    case 'waiting_decision':
      return t({ message: 'Waiting for a decision', context: 'XTM One CTEM case state' });
    case 'remediating':
      return t({ message: 'Remediating', context: 'XTM One CTEM case state' });
    case 'validating':
      return t({ message: 'Validating', context: 'XTM One CTEM case state' });
    case 'mitigated_watching':
      return t({ message: 'Mitigated, watched', context: 'XTM One CTEM case state' });
    case 'resolved':
      return t({ message: 'Resolved', context: 'XTM One CTEM case state' });
    case 'accepted_risk':
      return t({ message: 'Risk accepted', context: 'XTM One CTEM case state' });
    default:
      return state;
  }
};

const casePriorityLabel = (priority: string): string => {
  switch (priority) {
    case 'critical':
      return t({ message: 'Critical', context: 'XTM One CTEM case priority' });
    case 'high':
      return t({ message: 'High', context: 'XTM One CTEM case priority' });
    case 'medium':
      return t({ message: 'Medium', context: 'XTM One CTEM case priority' });
    case 'low':
      return t({ message: 'Low', context: 'XTM One CTEM case priority' });
    default:
      return priority;
  }
};

type CaseRow = ThirdPartyCtemCase & { endpoints: Array<ThirdPartyEndpoint> };

const Notice: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <Text variant="content-base" className="text-default-secondary">{children}</Text>
);

export const ThirdPartyXtmOneTab: FunctionComponent<{ thirdPartyId: string }> = ({ thirdPartyId }) => {
  const trpc = useTRPC();
  const { data: endpoints } = useQuery(trpc.thirdParties.getThirdPartyEndpoints.queryOptions({ thirdPartyId }));
  const { data, isLoading, isError } = useQuery(trpc.thirdParties.getThirdPartyCtemCases.queryOptions({ thirdPartyId }, { staleTime: CTEM_CASES_STALE_TIME_MS }));
  const byId = new Map((endpoints ?? []).map((endpoint) => [endpoint.id, endpoint]));

  const columns: Array<ColumnDefWithOptionsHeader<CaseRow, unknown>> = [
    { id: 'title', accessorKey: 'title', header: t`Case`, size: 320 },
    {
      id: 'endpoints',
      header: t`Endpoint`,
      size: 240,
      enableSorting: false,
      cell: ({ row }): ReactElement => (row.original.endpoints.length === 0
        ? <EmptyValue />
        : (
          <span className="flex flex-wrap gap-x-2">
            {row.original.endpoints.map((endpoint) => <AssetName key={endpoint.id} name={endpoint.name} derivedName={endpoint.derivedName} />)}
          </span>
        )),
    },
    { id: 'state', accessorFn: (row) => caseStateLabel(row.state), header: t`State`, size: 180 },
    {
      id: 'priority',
      accessorFn: (row) => (row.priority === null ? undefined : casePriorityLabel(row.priority)),
      sortUndefined: 'last',
      header: t`Priority`,
      size: 120,
      cell: ({ row }): ReactElement => (row.original.priority === null ? <EmptyValue /> : <>{casePriorityLabel(row.original.priority)}</>),
    },
    {
      id: 'owner',
      accessorFn: (row) => row.ownerName ?? undefined,
      sortUndefined: 'last',
      header: t`Owner`,
      size: 180,
      cell: ({ row }): ReactElement => (row.original.ownerName === null ? <EmptyValue /> : <>{row.original.ownerName}</>),
    },
    {
      id: 'openedAt',
      accessorFn: (row) => row.openedAt ?? undefined,
      sortUndefined: 'last',
      header: t`Opened on`,
      size: 140,
      cell: ({ row }): ReactElement => (row.original.openedAt === null ? <EmptyValue /> : <>{formatDate(row.original.openedAt)}</>),
    },
    {
      id: 'source',
      header: t`Source`,
      size: 120,
      enableSorting: false,
      cell: ({ row }): ReactElement => <SourceLink source="xtmone" href={row.original.url} label={t({ message: 'Case', context: 'XTM One source link' })} />,
    },
  ];

  if (isError || data?.available === false) {
    return (
      <SectionCard title={t`CTEM cases on its endpoints`} titleVariant="inside">
        <div className="flex items-center gap-3 py-2">
          <GapIcon name="server-off" size={20} className="shrink-0 text-default-secondary" />
          <Notice><Trans>XTM One could not be read, so the CTEM cases on this third party's endpoints are unknown. Try again later.</Trans></Notice>
        </div>
      </SectionCard>
    );
  }

  const rows = (data?.cases ?? []).map((found) => ({
    ...found,
    endpoints: found.endpointIds.flatMap((id) => byId.get(id) ?? []),
  }));

  return (
    <SectionCard title={t`CTEM cases on its endpoints`} titleVariant="inside">
      {data?.truncated === true && (
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>XTM One holds more cases on these endpoints than this list shows. Open XTM One to see them all.</Trans>
        </Text>
      )}
      <DataPageLayout
        data={rows}
        columns={columns}
        isLoading={isLoading}
        storageKey="thirdPartyCtemCases"
        initialSorting={[{ id: 'openedAt', desc: true }]}
        hidePagination
        emptyState={endpoints !== undefined && endpoints.length === 0
          ? <Notice><Trans>This third party has no endpoint yet: XTM One's cases are found by the endpoints they name.</Trans></Notice>
          : <Notice><Trans>XTM One shows you no CTEM case on this third party's endpoints.</Trans></Notice>}
      />
    </SectionCard>
  );
};
