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
import { SectionCard } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { formatDate } from '../../../utils';
import { assetNameText } from '../../../utils/asset-name-utils';
import { formatNumber } from '../../../utils/format-number';
import { SupportingAssetUpdateSheet } from '../../supporting-assets/components/supporting-asset-update-sheet';
import { LinkDataCarrierDrawer } from './link-data-carrier-drawer';

type MeasuredControl = inferRouterOutputs<TRPCRouter>['crqIndicators']['getScenarioMeasuredControls'][number];

type CheckedAsset = MeasuredControl['unlinkedCheckedAssets'][number];
type CarrierToExpose = MeasuredControl['carriersToExpose'][number];
type ProposedRow = CheckedAsset & {
  id: string,
  /** The link to the scenario's data the asset has with no role, absent for an asset linked to no data. */
  unqualifiedLink?: { id: string, primaryAssetName: string },
  /** The exposure of an asset carrying the data, which the reader sets. */
  exposure?: CarrierToExpose['exposure'],
};

/** How many assets a measured control proposes to link, qualify or expose, those it does not list included. */
export const proposedDataCarrierCount = (control: MeasuredControl): number =>
  control.carriersToExpose.length + control.unqualifiedLinkCount + control.unlinkedCheckedAssetCount;

const verdictChip = (verdict: CheckedAsset['verdict']): ReactElement => {
  switch (verdict) {
    case 'passed': return <Chip severity="low" label={t({ message: 'Passed', context: 'post-quantum TLS check verdict' })} />;
    case 'failed': return <Chip severity="high" label={t({ message: 'Failed', context: 'post-quantum TLS check verdict' })} />;
    case null: return <EmptyValue />;
  }
};

const LinkCell: FunctionComponent<{ row: ProposedRow }> = ({ row }) => {
  const { unqualifiedLink, exposure } = row;
  if (exposure !== undefined) {
    return exposure === 'unknown'
      ? <span><Trans>Carries the data, exposure unknown</Trans></span>
      : <span><Trans>Carries the data, not internet-facing</Trans></span>;
  }
  if (unqualifiedLink === undefined) {
    return <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>None</Trans></Text>;
  }
  const primaryAssetName = unqualifiedLink.primaryAssetName;
  return <span><Trans>{primaryAssetName}, role unknown</Trans></span>;
};

/**
 * The assets the scenario's data travels through whose exposure the reader should set, then those
 * it may travel through without counting: those linked to it with no role, which the reader
 * qualifies, then the tested internet-facing ones linked to no data at all.
 */
const ProposedDataCarriers: FunctionComponent<{ riskScenarioId: string, control: MeasuredControl }> = ({ riskScenarioId, control }) => {
  const [linking, setLinking] = useState<DataCarrierCandidate | null>(null);
  const [exposing, setExposing] = useState<string | null>(null);
  const unnamedAsset = t`Unnamed asset`;
  const rows: Array<ProposedRow> = [
    ...control.carriersToExpose.map((asset) => ({ ...asset, id: asset.supportingAssetId })),
    ...control.unqualifiedLinks.map(({ linkId, primaryAssetId: _primaryAssetId, primaryAssetName, ...asset }) =>
      ({ ...asset, id: linkId, unqualifiedLink: { id: linkId, primaryAssetName } })),
    ...control.unlinkedCheckedAssets.map((asset) => ({ ...asset, id: asset.supportingAssetId })),
  ];
  const shown = formatNumber(rows.length);
  const totalCount = proposedDataCarrierCount(control);
  const total = formatNumber(totalCount);

  const columns: Array<ColumnDefWithOptionsHeader<ProposedRow, unknown>> = [
    {
      id: 'asset',
      header: t`Supporting Asset`,
      size: 260,
      cell: ({ row }): ReactElement => <span className="font-medium">{assetNameText(row.original, unnamedAsset)}</span>,
    },
    {
      id: 'link',
      header: t`Link to the data`,
      size: 240,
      cell: ({ row }): ReactElement => <LinkCell row={row.original} />,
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
      cell: ({ row }): ReactElement => {
        const { supportingAssetId, unqualifiedLink, exposure } = row.original;
        const name = assetNameText(row.original, unnamedAsset);
        if (exposure !== undefined) {
          return (
            <Button type="button" priority="secondary" size="sm" onClick={() => setExposing(supportingAssetId)}>
              <Trans>Set the exposure</Trans>
            </Button>
          );
        }
        return (
          <Button
            type="button"
            priority="secondary"
            size="sm"
            onClick={() => setLinking({ supportingAssetId, name, ...(unqualifiedLink === undefined ? {} : { unqualifiedLink }) })}
          >
            {unqualifiedLink === undefined ? <Trans>Link to this scenario's data</Trans> : <Trans>Qualify the role</Trans>}
          </Button>
        );
      },
    },
  ];

  return (
    <SectionCard title={t`Assets to link or qualify`} contentClassName="flex flex-col gap-2">
      <Text variant="content-compact" className="text-default-secondary">
        <Trans>An asset linked to this scenario's data with no role, or a tested internet-facing asset linked to no data, counts in no harvest until you say it transmits or stores the data.</Trans>
        {' '}
        {control.carriersToExpose.length > 0 && (
          <>
            <Trans>An asset carrying the data whose exposure is unknown counts as your CRQ settings say, internal by default, and a harvest outside the perimeter records only internet-facing ones: set its exposure.</Trans>
            {' '}
          </>
        )}
        {totalCount > rows.length && <Trans>{shown} of {total} assets, failing ones first.</Trans>}
      </Text>
      <DataPageLayout data={rows} columns={columns} isLoading={false} storageKey="riskScenarioProposedDataCarriers" enableSorting={false} />
      <LinkDataCarrierDrawer riskScenarioId={riskScenarioId} asset={linking} onClose={() => setLinking(null)} />
      {exposing !== null && <SupportingAssetUpdateSheet supportingAssetId={exposing} open onClose={() => setExposing(null)} />}
    </SectionCard>
  );
};

/** The assets each measured control of a harvest now, decrypt later scenario proposes to link, qualify or expose; nothing for another outcome. */
export const ProposedDataCarriersCards: FunctionComponent<{ riskScenarioId: string }> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const { data } = useQuery(trpc.crqIndicators.getScenarioMeasuredControls.queryOptions({ riskScenarioId }));
  return (data ?? [])
    .filter((control) => control.carriersToExpose.length > 0 || control.unqualifiedLinks.length > 0 || control.unlinkedCheckedAssets.length > 0)
    .map((control) => <ProposedDataCarriers key={control.capabilityId} riskScenarioId={riskScenarioId} control={control} />);
};
