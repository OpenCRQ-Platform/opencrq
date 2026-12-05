import { Chip, Skeleton, SkeletonGroup, Text } from '@filigran/design-system';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { AssetName } from '../../../components/shared/asset-name';
import { InfoTooltip, SectionCard } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { formatDollar } from '../../../utils';
import { misconfigurationLabel } from '../../finding-detail/misconfiguration-vocabulary';
import { OlderThanAleChip } from '../../treatment-plans/ui/plan-chips';
import { AleReductionFigure } from './ale-reduction-figure';

type PriorityMisconfiguration = NonNullable<inferRouterOutputs<TRPCRouter>['crqIndicators']['getScenarioPriorityMisconfigurations']>['findings'][number];

const notPriced = (gain: PriorityMisconfiguration['gain']): ReactElement | null => {
  switch (gain.state) {
    case 'amount':
      return null;
    case 'zero':
      return <Trans>Fixing every failing asset of this control does not lower the simulated annual loss of this scenario, so no single asset does either.</Trans>;
    case 'none-failing':
      return <Trans>The latest simulation of this scenario counted no failing asset for this control. Recompute the scenario's control levers to price this fix.</Trans>;
    case 'no-ale':
      return <Trans>The control levers were computed while this scenario had no annual loss exposure. Give the scenario a threat event frequency and a loss magnitude, then recompute them.</Trans>;
    case 'not-computed':
      return <Trans>No simulation has priced the control levers of this scenario yet. Run a CRQ simulation.</Trans>;
  }
};

const GainCell: FunctionComponent<{ finding: PriorityMisconfiguration, aleMean: number | null }> = ({ finding, aleMean }) => {
  const { gain, controlName, olderThanHeadline } = finding;
  if (gain.state === 'amount') {
    const control = controlName ?? '';
    const share = plural(gain.failingAssets, {
      one: `The whole lever of ${control}: this is its only failing asset.`,
      other: `1 of # failing assets: a share of the ${control} lever.`,
    });
    return (
      <div className="flex flex-col items-start gap-1">
        <AleReductionFigure mean={gain.mean} p10={gain.p10} p90={gain.p90} baselineAle={aleMean} />
        <Text variant="content-caption" className="text-default-secondary">{share}</Text>
        {olderThanHeadline && <OlderThanAleChip />}
      </div>
    );
  }
  const reason = notPriced(gain);
  return (
    <div className="flex items-center gap-1">
      {gain.state === 'zero' ? <span>{formatDollar(0)}</span> : <EmptyValue />}
      {reason !== null && <InfoTooltip label={t`Why this gain has no figure`}>{reason}</InfoTooltip>}
    </div>
  );
};

const AssetCell: FunctionComponent<{ finding: PriorityMisconfiguration }> = ({ finding }) => {
  const supplierNames = finding.suppliers.map((supplier) => supplier.name).join(', ');
  return (
    <div className="flex flex-col items-start gap-1">
      <AssetName name={finding.name} derivedName={finding.derivedName} className="font-medium" />
      {finding.suppliers.length > 0 && (
        <span className="flex flex-wrap items-center gap-2">
          <Chip label={t`Ask the supplier`} />
          <Text as="span" variant="content-caption" className="text-default-secondary">{supplierNames}</Text>
        </span>
      )}
    </div>
  );
};

/**
 * The misconfigurations on the assets carrying a harvest now, decrypt later scenario's data, largest
 * "fix this asset" gain first. Nothing for a scenario of another outcome.
 */
export const PriorityMisconfigurationsCard: FunctionComponent<{ riskScenarioId: string }> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { data, isLoading } = useQuery(trpc.crqIndicators.getScenarioPriorityMisconfigurations.queryOptions({ riskScenarioId }));
  if (!isLoading && !data) {
    return null;
  }

  const columns: Array<ColumnDefWithOptionsHeader<PriorityMisconfiguration, unknown>> = [
    {
      id: 'finding',
      header: t`Misconfiguration`,
      size: 300,
      cell: ({ row }): ReactElement => <span>{misconfigurationLabel(row.original.kind, row.original.port)}</span>,
    },
    {
      id: 'asset',
      header: t`Supporting Asset`,
      size: 280,
      cell: ({ row }): ReactElement => <AssetCell finding={row.original} />,
    },
    {
      id: 'gain',
      header: t`Fix gain (share)`,
      size: 280,
      cell: ({ row }): ReactElement => <GainCell finding={row.original} aleMean={data?.aleMean ?? null} />,
    },
  ];

  return (
    <SectionCard
      title={t`Misconfigurations to fix first`}
      headerAction={(
        <InfoTooltip label={t`How these findings are ordered`} side="bottom">
          <span><Trans>The misconfigurations on the assets transmitting or storing this scenario's data, a supplier's endpoints included. A supplier's endpoint is theirs to fix.</Trans></span>
          <span><Trans>Each gain is the asset's share of the lever of fixing every asset failing the check: the lever divided by the number of failing assets, whatever data each one carries.</Trans></span>
        </InfoTooltip>
      )}
    >
      {isLoading || !data ? (
        <SkeletonGroup label={t`Loading`} loading className="flex flex-col gap-3">
          <Skeleton className="h-24 w-full" />
        </SkeletonGroup>
      ) : data.findings.length === 0 ? (
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>No asset transmitting or storing this scenario's data has a misconfiguration.</Trans>
        </Text>
      ) : (
        <DataPageLayout
          data={data.findings}
          columns={columns}
          isLoading={false}
          storageKey="riskScenarioPriorityMisconfigurations"
          enableSorting={false}
          hideToolbar
          onClickRow={(row) => {
            void navigate({
              to: '/$tenantId/{-$organizationId}/findings/$evidenceId',
              params: (prev) => ({ ...prev, tenantId: prev.tenantId!, evidenceId: row.original.id }),
            });
          }}
        />
      )}
    </SectionCard>
  );
};
