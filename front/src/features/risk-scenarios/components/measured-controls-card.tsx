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
import type { StrengthRung } from '@app/module/client';
import type { MeasuredLevers } from './measured-control-levers';
import type { WhatIfEntry } from '../scenario-control-rows-utils';
import { CardField, InfoField, MetricInfo, SectionCard } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { formatDate } from '../../../utils';
import { assetNameText } from '../../../utils/asset-name-utils';
import { formatNumber } from '../../../utils/format-number';
import { NamedRungScale } from '../../controls/capability/ui/named-rung-scale';
import { strengthLabel } from '../../controls/capability/ui/strength-label';
import { SupportingAssetUpdateSheet } from '../../supporting-assets/components/supporting-asset-update-sheet';
import { coveragePercent } from '../measured-controls-utils';
import { LinkDataCarrierDrawer } from './link-data-carrier-drawer';
import { MeasuredCarriersTable } from './measured-carriers-table';
import { MeasuredControlLevers } from './measured-control-levers';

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
  const totalCount = control.carriersToExpose.length + control.unqualifiedLinkCount + control.unlinkedCheckedAssetCount;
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
    <div className="flex flex-col gap-2">
      <Text as="h3" variant="title-xs"><Trans>Assets to link or qualify</Trans></Text>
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
    </div>
  );
};

/** The rung one passing asset proves, as the coverage service reads it. */
const PROVEN_BY_A_PASS: StrengthRung = 'L1';

interface MeasuredControlCardProps {
  riskScenarioId: string,
  control: MeasuredControl,
  levers?: MeasuredLevers,
  steps?: ReadonlyArray<WhatIfEntry>,
}

export const MeasuredControlCard: FunctionComponent<MeasuredControlCardProps> = ({ riskScenarioId, control, levers, steps }) => {
  const absent = control.assets === 0;
  const percent = coveragePercent(control.coverage);
  const strength = strengthLabel(control.strengthRung, control.capabilityExternalId);
  const assets = formatNumber(control.assets);
  const passed = formatNumber(control.passed);
  const untested = formatNumber(control.untested);
  const declared = coveragePercent(control.declaredCoverage);
  const tested = formatNumber(control.passed + control.failed);
  const declaredStrength = strengthLabel(control.declaredStrengthRung, control.capabilityExternalId);
  const proven = strengthLabel(PROVEN_BY_A_PASS, control.capabilityExternalId);
  const declaredLine = t`Declared: ${declaredStrength}, ${declared}% coverage.`;
  const measuredLine = control.passed + control.failed === 0
    ? t`No asset carrying the data has been tested yet, so the declared level and coverage count for every one of them.`
    : control.passed === 0
      ? t`Measured: none of the ${tested} tested assets negotiates a hybrid post-quantum key exchange. The declared level and coverage count only for the untested assets (${untested}).`
      : t`Measured: ${passed} of ${tested} tested assets negotiate a hybrid post-quantum key exchange, so the tests confirm at least ${proven} on those. The declared level and coverage count only for the untested assets (${untested}).`;
  const declaredVersusMeasured = `${declaredLine} ${measuredLine}`;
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
              <Trans>Out of {assets} supporting assets transmitting or storing the data. The coverage counts a passed asset as protected, a failed one as not, and an untested one at the declared coverage: {passed} passed + {declared}% declared on {untested} untested, over {assets}, is {percent}%.</Trans>
            </Text>
            <Text variant="content-compact" className="col-span-5">{declaredVersusMeasured}</Text>
            <div className="col-span-5">
              <NamedRungScale controlExternalId={control.capabilityExternalId} declared={control.declaredStrengthRung} />
            </div>
          </div>
        )}
      {!absent && <MeasuredCarriersTable carriers={control.carriers} declaredCoverage={control.declaredCoverage} />}
      {!absent && levers !== undefined && (
        <MeasuredControlLevers
          levers={levers}
          ownFailed={control.failed - control.failingEndpoints}
          supplierFailed={control.failingEndpoints}
          strengthRung={control.strengthRung}
          steps={steps ?? []}
        />
      )}
      {(control.carriersToExpose.length > 0 || control.unqualifiedLinks.length > 0 || control.unlinkedCheckedAssets.length > 0) && <ProposedDataCarriers riskScenarioId={riskScenarioId} control={control} />}
    </SectionCard>
  );
};

/** The controls a harvest now, decrypt later scenario measures on its own assets, nothing for another outcome. */
export const MeasuredControlsCard: FunctionComponent<{ riskScenarioId: string }> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const { data } = useQuery(trpc.crqIndicators.getScenarioMeasuredControls.queryOptions({ riskScenarioId }));
  const { data: levers } = useQuery(trpc.crqIndicators.getScenarioMeasuredLevers.queryOptions({ riskScenarioId }));
  const { data: whatIf } = useQuery(trpc.crqIndicators.getWhatIfResults.queryOptions({ riskScenarioId }));
  return (data ?? []).map((control) => (
    <MeasuredControlCard
      key={control.capabilityId}
      riskScenarioId={riskScenarioId}
      control={control}
      levers={levers?.find((entry) => entry.controlId === control.capabilityId)}
      steps={(whatIf ?? []).filter((entry) => entry.controlId === control.capabilityId)}
    />
  ));
};
