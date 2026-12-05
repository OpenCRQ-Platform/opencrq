import { Button, Chip, Text } from '@filigran/design-system';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import type { inferRouterOutputs } from '@trpc/server';
import type { FunctionComponent, ReactElement } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { DataCarrierCandidate } from './link-data-carrier-drawer';
import { CardField, InfoField, MetricInfo, SectionCard } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { formatDate } from '../../../utils';
import { assetNameText } from '../../../utils/asset-name-utils';
import { formatNumber } from '../../../utils/format-number';
import { strengthLabel } from '../../controls/capability/ui/strength-label';
import { coveragePercent, rungTitle } from '../measured-controls-utils';
import type { MeasuredLevers } from './measured-control-levers';
import { LinkDataCarrierDrawer } from './link-data-carrier-drawer';
import { MeasuredControlLevers } from './measured-control-levers';

type MeasuredControl = inferRouterOutputs<TRPCRouter>['crqIndicators']['getScenarioMeasuredControls'][number];
type UncheckedRow = MeasuredControl['unlinkedCheckedAssets'][number] & { id: string };

const verdictChip = (verdict: UncheckedRow['verdict']): ReactElement => {
  switch (verdict) {
    case 'passed': return <Chip severity="low" label={t({ message: 'Passed', context: 'post-quantum TLS check verdict' })} />;
    case 'failed': return <Chip severity="high" label={t({ message: 'Failed', context: 'post-quantum TLS check verdict' })} />;
    case null: return <EmptyValue />;
  }
};

const UnlinkedCheckedAssets: FunctionComponent<{ riskScenarioId: string, control: MeasuredControl }> = ({ riskScenarioId, control }) => {
  const [linking, setLinking] = useState<DataCarrierCandidate | null>(null);
  const unnamedAsset = t`Unnamed asset`;
  const rows: Array<UncheckedRow> = control.unlinkedCheckedAssets.map((asset) => ({ ...asset, id: asset.supportingAssetId }));
  const shown = formatNumber(rows.length);
  const total = formatNumber(control.unlinkedCheckedAssetCount);

  const columns: Array<ColumnDefWithOptionsHeader<UncheckedRow, unknown>> = [
    {
      id: 'asset',
      header: t`Supporting Asset`,
      size: 260,
      cell: ({ row }): ReactElement => <span className="font-medium">{assetNameText(row.original, unnamedAsset)}</span>,
    },
    {
      id: 'verdict',
      header: t`Verdict`,
      size: 120,
      cell: ({ row }): ReactElement => verdictChip(row.original.verdict),
    },
    {
      id: 'checkedAt',
      header: t`Checked on`,
      size: 140,
      cell: ({ row }): ReactElement => (row.original.checkedAt === null ? <EmptyValue /> : <span>{formatDate(row.original.checkedAt)}</span>),
    },
    {
      id: 'action',
      header: '',
      size: 220,
      cell: ({ row }): ReactElement => (
        <Button
          type="button"
          priority="secondary"
          size="sm"
          onClick={() => setLinking({ supportingAssetId: row.original.supportingAssetId, name: assetNameText(row.original, unnamedAsset) })}
        >
          <Trans>Link to this scenario's data</Trans>
        </Button>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-2">
      <Text as="h3" variant="title-xs"><Trans>Tested internet-facing assets linked to no data</Trans></Text>
      <Text variant="content-compact" className="text-default-secondary">
        {control.unlinkedCheckedAssetCount > rows.length
          ? <Trans>{shown} of {total} assets, failing ones first. They count in no scenario until they are linked to the data they carry.</Trans>
          : <Trans>They count in no scenario until they are linked to the data they carry.</Trans>}
      </Text>
      <DataPageLayout data={rows} columns={columns} isLoading={false} storageKey="riskScenarioUnlinkedCheckedAssets" enableSorting={false} />
      <LinkDataCarrierDrawer riskScenarioId={riskScenarioId} asset={linking} onClose={() => setLinking(null)} />
    </div>
  );
};

interface MeasuredControlCardProps {
  riskScenarioId: string,
  control: MeasuredControl,
  levers?: MeasuredLevers,
}

export const MeasuredControlCard: FunctionComponent<MeasuredControlCardProps> = ({ riskScenarioId, control, levers }) => {
  const absent = control.assets === 0;
  const percent = coveragePercent(control.coverage);
  const strength = control.strengthRungLabel === null ? strengthLabel(control.strengthRung) : rungTitle(control.strengthRungLabel);
  const assets = formatNumber(control.assets);
  const { name } = control;
  return (
    <SectionCard
      title={(
        <span className="flex items-center gap-1.5">
          {t`${name}, measured on this scenario's data`}
          <MetricInfo
            title={t`Measured coverage`}
            what={t`The share of the supporting assets transmitting or storing this scenario's data that the control protects.`}
            how={t`An asset whose latest OpenAEV check passed counts as protected, one whose check failed as not protected. An asset no check reached counts at the coverage declared for the control, and as not protected when none is declared.`}
            caveat={t`A passing check proves at least the first rung above absent, so the strength reads that rung when one asset passes.`}
          />
        </span>
      )}
      contentClassName="flex flex-col gap-4"
    >
      {absent
        ? (
          <Text variant="content-compact" className="text-default-secondary">
            <Trans>No supporting asset transmits or stores this scenario's data, so the control reads as absent. Link the assets carrying it to its primary assets to measure the control.</Trans>
          </Text>
        )
        : (
          <div className="grid grid-cols-5 gap-4">
            <CardField title={t`Coverage`}>
              <Text as="span" variant="content-compact-bold" className="tabular-nums">{t`${percent}%`}</Text>
            </CardField>
            <InfoField title={t`Strength`} value={strength} />
            <InfoField title={t({ message: 'Passed', context: 'assets whose post-quantum TLS check passed' })} value={formatNumber(control.passed)} />
            <InfoField title={t({ message: 'Failed', context: 'assets whose post-quantum TLS check failed' })} value={formatNumber(control.failed)} />
            <InfoField title={t`Untested`} value={formatNumber(control.untested)} />
            <Text variant="content-compact" className="col-span-5 text-default-secondary">
              <Trans>Out of {assets} supporting assets transmitting or storing the data.</Trans>
            </Text>
          </div>
        )}
      {!absent && levers !== undefined && <MeasuredControlLevers levers={levers} failed={control.failed} strengthRung={control.strengthRung} />}
      {control.unlinkedCheckedAssets.length > 0 && <UnlinkedCheckedAssets riskScenarioId={riskScenarioId} control={control} />}
    </SectionCard>
  );
};

/** The controls a harvest now, decrypt later scenario measures on its own assets, nothing for another outcome. */
export const MeasuredControlsCard: FunctionComponent<{ riskScenarioId: string }> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const { data } = useQuery(trpc.crqIndicators.getScenarioMeasuredControls.queryOptions({ riskScenarioId }));
  const { data: levers } = useQuery(trpc.crqIndicators.getScenarioMeasuredLevers.queryOptions({ riskScenarioId }));
  return (data ?? []).map((control) => (
    <MeasuredControlCard
      key={control.capabilityId}
      riskScenarioId={riskScenarioId}
      control={control}
      levers={levers?.find((entry) => entry.controlId === control.capabilityId)}
    />
  ));
};
