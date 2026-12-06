import { Skeleton, SkeletonGroup, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactElement } from 'react';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { InfoTooltip, SectionCard, TooltipHint, TooltipHintProvider } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { formatDateTime, formatDollar, formatDollarChange } from '../../../utils';
import { AleReductionFigure } from '../../risk-scenarios/components/ale-reduction-figure';
import { leverOfShare } from '../../risk-scenarios/measured-controls-utils';

type FixAssetScenarioRow = inferRouterOutputs<TRPCRouter>['crqIndicators']['getFixAssetGains'][number];

const COLUMN_SIZES = { name: 320, ale: 180, gain: 280 };

const NotComputed: FunctionComponent<{ label: string, reason: ReactElement }> = ({ label, reason }) => (
  <div className="flex items-center gap-1">
    <span className="text-default-secondary">{label}</span>
    <InfoTooltip label={t`Why this gain is not computed`}>{reason}</InfoTooltip>
  </div>
);

const shareCaption = (gain: { failingAssets: number, mean: number }, controlName: string, thirdParty: FixAssetScenarioRow['thirdParty']): string => {
  const { failingAssets } = gain;
  const total = formatDollarChange(-leverOfShare(gain).mean);
  if (thirdParty === null) {
    return plural(failingAssets, {
      one: `The whole lever of ${controlName}: this is its only failing asset.`,
      other: `≈1/# of ${total}, fixing all # failing assets`,
    });
  }
  const thirdPartyName = thirdParty.name;
  return plural(failingAssets, {
    one: `Ask ${thirdPartyName}: this is its only endpoint failing ${controlName}.`,
    other: `Ask ${thirdPartyName}: ≈1/# of ${total}, the gain if it fixes all # failing endpoints`,
  });
};

const ASSET_PASSES_LINE = (): string => t`This asset already negotiates hybrid post-quantum key exchange; fixing this does not change the encrypted data exfiltration risk.`;

const NO_RULE_LINE = (): string => t`No measurement rule counts this kind of misconfiguration against a control, so fixing it changes no risk figure.`;

const notMeasuredLine = (controlName: string): string =>
  t`This misconfiguration counts against ${controlName}: it lowers that control's tested efficacy in every scenario of its scope, with no share priced per asset.`;

const FixAssetGainCell: FunctionComponent<{ row: FixAssetScenarioRow }> = ({ row }) => {
  const { gain, controlName, thirdParty, aleMean: baselineAle, olderThanHeadline, computedAt } = row;
  const computedOn = computedAt === null ? null : formatDateTime(computedAt);
  switch (gain.state) {
    case 'asset-passes':
      return <Text variant="content-caption" className="text-default-secondary">{ASSET_PASSES_LINE()}</Text>;
    case 'no-rule':
      return <Text variant="content-caption" className="text-default-secondary">{NO_RULE_LINE()}</Text>;
    case 'not-measured':
      return <Text variant="content-caption" className="text-default-secondary">{notMeasuredLine(controlName ?? '')}</Text>;
    case 'amount': {
      const share = shareCaption(gain, controlName ?? '', thirdParty);
      return (
        <div className="flex min-w-0 flex-col items-start">
          <AleReductionFigure
            mean={gain.mean}
            p10={gain.p10}
            p90={gain.p90}
            baselineAle={baselineAle}
            oneLine
            hintExtra={olderThanHeadline
              ? <span>{computedOn === null ? t`Older than the ALE` : t`Older than the ALE, computed on ${computedOn}`}</span>
              : undefined}
          />
          <TooltipHint hint={share}>
            <span className="block min-w-0 max-w-full truncate text-xs text-default-secondary">{share}</span>
          </TooltipHint>
        </div>
      );
    }
    case 'zero':
      return (
        <div className="flex items-center gap-1">
          <span>{formatDollar(0)}</span>
          <InfoTooltip label={t`Why fixing it is worth nothing`}>
            <Trans>Fixing every failing asset of this control does not lower the simulated annual loss of this scenario, so no single asset does either.</Trans>
          </InfoTooltip>
        </div>
      );
    case 'none-failing':
      return (
        <NotComputed
          label={t`Not priced`}
          reason={<Trans>The latest simulation of this scenario counted no failing asset for this control: the check failed after it. Recompute the scenario's control levers to price this fix.</Trans>}
        />
      );
    case 'no-ale':
      return (
        <NotComputed
          label={t`Not computed`}
          reason={<Trans>The control levers were computed while this scenario had no annual loss exposure, so no fix could be priced. Give the scenario a threat event frequency and a loss magnitude, then recompute them.</Trans>}
        />
      );
    case 'not-computed':
      return (
        <NotComputed
          label={t`Not computed`}
          reason={<Trans>No simulation has priced the control levers of this scenario yet. Run a CRQ simulation.</Trans>}
        />
      );
  }
};

const gainColumn = (): ColumnDefWithOptionsHeader<FixAssetScenarioRow, unknown> => ({
  id: 'gain',
  accessorFn: (row) => (row.gain.state === 'amount' ? row.gain.mean : null),
  header: t`Fix gain (share)`,
  size: COLUMN_SIZES.gain,
  cell: ({ row }): ReactElement => <FixAssetGainCell row={row.original} />,
});

const scenarioColumns = (withGain: boolean): Array<ColumnDefWithOptionsHeader<FixAssetScenarioRow, unknown>> => [
  {
    id: 'name',
    accessorFn: (row) => row.name,
    header: t`Risk scenario`,
    size: COLUMN_SIZES.name,
    cell: ({ row }): ReactElement => {
      const { id, name, organizationId } = row.original;
      return (
        <Link
          to="/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId"
          params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', organizationId, riskScenarioId: id })}
          className="text-filigran-brand-primary hover:underline focus-visible:underline"
        >
          {name}
        </Link>
      );
    },
  },
  {
    id: 'ale',
    accessorFn: (row) => row.aleMean,
    header: t`Annual Loss Exposure`,
    size: COLUMN_SIZES.ale,
    cell: ({ row }): ReactElement => (row.original.aleMean === null ? <EmptyValue /> : <span>{formatDollar(row.original.aleMean)}</span>),
  },
  ...(withGain ? [gainColumn()] : []),
];

const FixAssetGainsInfoTooltip: FunctionComponent = () => (
  <InfoTooltip label={t`How these gains are computed`} side="bottom">
    <span><Trans>This finding carries no risk of its own: the risk comes from the control a measurement rule counts its kind against. Each gain is a share of that control's lever, not an exact evaluation of this asset.</Trans></span>
    <span><Trans>The lever is the annual loss the scenario would lose if every one of your assets failing the check passed, priced on the run's own worlds. The share divides it by the number of failing assets, whatever data each one carries.</Trans></span>
    <span><Trans>A third party's endpoint is theirs to fix: its share is of asking that third party to fix every one of its endpoints failing the check, never of your own lever.</Trans></span>
  </InfoTooltip>
);

interface FixAssetGainsCardProps {
  supportingAssetId: string,
  checkName: Extract<MisconfigurationCheck, 'tls-pqc'>,
  kind: MisconfigurationKind,
}

/** The line above the scenarios when every row says the same thing and the gain column has nothing to add, null otherwise. */
const sharedLineOf = (rows: ReadonlyArray<FixAssetScenarioRow>): string | null => {
  const first = rows.at(0);
  if (first === undefined || rows.some((row) => row.gain.state !== first.gain.state)) {
    return null;
  }
  switch (first.gain.state) {
    case 'asset-passes':
      return ASSET_PASSES_LINE();
    case 'no-rule':
      return NO_RULE_LINE();
    case 'not-measured':
      return notMeasuredLine(first.controlName ?? '');
    case 'amount':
    case 'zero':
    case 'none-failing':
    case 'no-ale':
    case 'not-computed':
      return null;
  }
};

/** What fixing a misconfiguration is worth in each harvest now, decrypt later scenario whose data its asset carries. */
export const FixAssetGainsCard: FunctionComponent<FixAssetGainsCardProps> = ({ supportingAssetId, checkName, kind }) => {
  const trpc = useTRPC();
  const { data, isLoading, isError } = useQuery(trpc.crqIndicators.getFixAssetGains.queryOptions({ supportingAssetId, checkName, kind }));
  const sharedLine = data === undefined ? null : sharedLineOf(data);

  return (
    <SectionCard title={t`What fixing it is worth`} headerAction={<FixAssetGainsInfoTooltip />}>
      {isLoading ? (
        <SkeletonGroup label={t`Loading`} loading className="flex flex-col gap-3">
          <Skeleton className="h-24 w-full" />
        </SkeletonGroup>
      ) : isError || data === undefined ? (
        <Text variant="content-compact" className="text-default-secondary"><Trans>Could not load the risk scenarios.</Trans></Text>
      ) : data.length === 0 ? (
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>This asset carries the data of none of your encrypted data exfiltration scenarios, so fixing it lowers none of their risk. Link it to the primary assets whose data it transmits or stores.</Trans>
        </Text>
      ) : (
        <div className="flex flex-col gap-2">
          <Text variant="content-compact">
            {sharedLine ?? <Trans>Each gain is about 1/N of fixing all N failing assets of its scenario, and the shares do not add up exactly.</Trans>}
          </Text>
          <TooltipHintProvider>
            <DataPageLayout
              data={data}
              columns={scenarioColumns(sharedLine === null)}
              storageKey="fix-asset-gains"
              enableSorting={false}
              hideToolbar
            />
          </TooltipHintProvider>
        </div>
      )}
    </SectionCard>
  );
};
