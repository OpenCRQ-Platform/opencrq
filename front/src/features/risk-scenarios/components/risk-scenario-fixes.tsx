import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { Chip, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { usePersistedPageSize } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { formatNumber } from '../../../utils/format-number';
import { CveGainCell } from './cve-gain-cell';
import { FailingFixGainCell } from './failing-fix-gain-cell';
import { FixGainsInfoTooltip } from './fix-gains-info-tooltip';
import { ScenarioMixturePendingNotice } from './scenario-mixture-pending-notice';

type ScenarioFix = inferRouterOutputs<TRPCRouter>['riskScenarios']['listFixesForRiskScenario']['items'][number];
type ScenarioFixRow = ScenarioFix & { id: string };

const TABLE_ID = 'riskScenario.fixes';
const PAGE_LIMIT = 50;

const FixGainHeader = (): ReactElement => (
  <span className="flex items-center gap-1.5">
    {t`Fix gain`}
    <FixGainsInfoTooltip />
  </span>
);

const FixCell: FunctionComponent<{ fix: ScenarioFix }> = ({ fix }) => {
  if (fix.kind === 'vulnerability') {
    return (
      <span className="flex items-baseline gap-2 min-w-0">
        <span className="font-mono font-medium shrink-0">{fix.cveId}</span>
        {fix.cveTitle && <Text as="span" variant="content-compact" className="text-default-secondary truncate">{fix.cveTitle}</Text>}
      </span>
    );
  }
  return (
    <span className="flex flex-col min-w-0">
      <span className="font-medium truncate">{fix.controlName}</span>
      <Text as="span" variant="content-caption" className="text-default-secondary truncate">
        {fix.thirdParty === null ? <Trans>Fix your failing assets</Trans> : <Trans>Ask the third party to fix its failing endpoints</Trans>}
      </Text>
    </span>
  );
};

interface RiskScenarioFixesProps {
  riskScenarioId: string,
}

/**
 * Every fix of the scenario in one ranking by what it removes from the annual loss: its CVEs, and for a
 * harvest now, decrypt later scenario the failing assets of each measured control, the tenant's own
 * and each third party's to ask for.
 */
export const RiskScenarioFixes: FunctionComponent<RiskScenarioFixesProps> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { pageSize } = usePersistedPageSize(TABLE_ID, PAGE_LIMIT);
  const [page, setPage] = useState(1);

  const { data, isLoading, isPlaceholderData, isFetching } = useQuery(trpc.riskScenarios.listFixesForRiskScenario.queryOptions(
    { riskScenarioId, page, limit: pageSize },
    { placeholderData: keepPreviousData },
  ));

  const baselineAle = data?.baselineAle ?? null;
  const rows: Array<ScenarioFixRow> = (data?.items ?? []).map((fix) => ({ ...fix, id: fix.key }));

  const whoFixesColumns: Array<ColumnDefWithOptionsHeader<ScenarioFixRow, unknown>> = data?.withLevers
    ? [{
      id: 'whoFixes',
      header: t`Who fixes`,
      size: 200,
      cell: ({ row }): ReactElement => {
        const { original } = row;
        const thirdParty = original.kind === 'misconfiguration' ? original.thirdParty : null;
        return thirdParty === null ? <span><Trans>You</Trans></span> : <span className="font-medium truncate">{thirdParty.name}</span>;
      },
    }]
    : [];

  const columns: Array<ColumnDefWithOptionsHeader<ScenarioFixRow, unknown>> = [
    {
      id: 'fix',
      header: t`Fix`,
      size: 320,
      cell: ({ row }): ReactElement => <FixCell fix={row.original} />,
    },
    {
      id: 'type',
      header: t`Type`,
      size: 160,
      cell: ({ row }): ReactElement => (
        <Chip label={row.original.kind === 'vulnerability' ? t`Vulnerability` : t`Misconfiguration`} />
      ),
    },
    {
      id: 'gain',
      header: (): ReactElement => <FixGainHeader />,
      size: 240,
      cell: ({ row }): ReactElement => {
        const { original } = row;
        return original.kind === 'vulnerability'
          ? <CveGainCell gain={original.gain} baselineAle={baselineAle} />
          : <FailingFixGainCell lever={original.gain} baselineAle={baselineAle} olderThanHeadline={original.olderThanHeadline} />;
      },
    },
    ...whoFixesColumns,
    {
      id: 'affectedAssets',
      header: t`Affected assets`,
      size: 140,
      cell: ({ row }): ReactElement => <span>{formatNumber(row.original.affectedAssets)}</span>,
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      {data?.mixturePending && <ScenarioMixturePendingNotice />}
      <DataPageLayout
        data={rows}
        total={data?.total ?? 0}
        columns={columns}
        isLoading={isLoading}
        isPlaceholderData={isPlaceholderData}
        isFetching={isFetching}
        storageKey={TABLE_ID}
        initialPageSize={PAGE_LIMIT}
        enableSorting={false}
        pageIndex={page - 1}
        onServerPageChange={(pagination) => setPage(pagination.pageIndex + 1)}
        emptyState={(
          <div className="flex flex-col items-center gap-2 py-12 text-center text-default-secondary">
            <p><Trans>No fix to rank on this scenario.</Trans></p>
          </div>
        )}
        onClickRow={(row) => {
          const fix = row.original;
          if (fix.kind === 'vulnerability') {
            void navigate({
              from: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/findings',
              to: '/$tenantId/{-$organizationId}/findings/cve/$cveId',
              params: { cveId: fix.cveId },
            });
          } else if (fix.thirdParty === null) {
            void navigate({
              from: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/findings',
              to: '/$tenantId/{-$organizationId}/controls/$controlId',
              params: { controlId: fix.controlId },
            });
          } else {
            void navigate({
              from: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/findings',
              to: '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId',
              params: { thirdPartyId: fix.thirdParty.id },
            });
          }
        }}
      />
    </div>
  );
};
