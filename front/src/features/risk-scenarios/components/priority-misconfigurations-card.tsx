import { Skeleton, SkeletonGroup, Text } from '@filigran/design-system';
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
import { formatDollar, formatDollarChange } from '../../../utils';
import { assetNameText } from '../../../utils/asset-name-utils';
import { formatNumber } from '../../../utils/format-number';
import { misconfigurationLabel } from '../../finding-detail/misconfiguration-vocabulary';
import { securityNeedLabel } from '../../primary-assets/primary-asset-fields-labels';
import { OlderThanAleChip } from '../../treatment-plans/ui/plan-chips';
import { commonLeverOf, leverOfShare } from '../measured-controls-utils';
import { AleReductionFigure } from './ale-reduction-figure';

type PriorityMisconfigurations = NonNullable<inferRouterOutputs<TRPCRouter>['crqIndicators']['getScenarioPriorityMisconfigurations']>;
type PriorityMisconfiguration = PriorityMisconfigurations['findings'][number];
type ThirdPartyFix = PriorityMisconfigurations['thirdParties'][number] & { id: string };
type FixAssetGain = PriorityMisconfiguration['gain'];
type FailingFixLever = Exclude<FixAssetGain, { state: 'asset-passes' | 'not-measured' | 'no-rule' }>;

const notPriced = (gain: FailingFixLever): ReactElement | null => {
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

const UnpricedGain: FunctionComponent<{ gain: FailingFixLever }> = ({ gain }) => {
  const reason = notPriced(gain);
  return (
    <div className="flex items-center gap-1">
      {gain.state === 'zero' ? <span>{formatDollar(0)}</span> : <EmptyValue />}
      {reason !== null && <InfoTooltip label={t`Why this gain has no figure`}>{reason}</InfoTooltip>}
    </div>
  );
};

const GainCell: FunctionComponent<{ finding: PriorityMisconfiguration, aleMean: number | null }> = ({ finding, aleMean }) => {
  const { gain, controlName, olderThanHeadline } = finding;
  if (gain.state === 'asset-passes') {
    return (
      <Text variant="content-caption" className="text-default-secondary">
        <Trans>This asset already negotiates hybrid post-quantum key exchange; fixing this does not change the encrypted data exfiltration risk.</Trans>
      </Text>
    );
  }
  if (gain.state === 'no-rule') {
    return (
      <Text variant="content-caption" className="text-default-secondary">
        <Trans>No measurement rule counts this kind of misconfiguration against a control, so fixing it changes no risk figure.</Trans>
      </Text>
    );
  }
  if (gain.state === 'not-measured') {
    const counted = controlName ?? '';
    return (
      <Text variant="content-caption" className="text-default-secondary">
        <Trans>Counts against {counted}: it lowers that control's tested efficacy in every scenario of its scope, with no share priced per asset.</Trans>
      </Text>
    );
  }
  if (gain.state !== 'amount') {
    return <UnpricedGain gain={gain} />;
  }
  const control = controlName ?? '';
  const total = formatDollarChange(-leverOfShare(gain).mean);
  const share = plural(gain.failingAssets, {
    one: `The whole lever of ${control}: this is its only failing asset.`,
    other: `≈1/# of ${total}`,
  });
  return (
    <div className="flex flex-col items-start gap-1">
      <AleReductionFigure mean={gain.mean} p10={gain.p10} p90={gain.p90} baselineAle={aleMean} />
      <Text variant="content-caption" className="text-default-secondary">{share}</Text>
      {olderThanHeadline && <OlderThanAleChip />}
    </div>
  );
};

/** The lever every row divides, named once above the list rather than read off rows that all show the same share. */
const CommonLeverLine: FunctionComponent<{ findings: ReadonlyArray<PriorityMisconfiguration> }> = ({ findings }) => {
  const priced = findings.flatMap(({ gain, controlName }) => (gain.state === 'amount' ? [{ ...gain, controlName }] : []));
  const lever = priced.length > 1 ? commonLeverOf(priced) : null;
  if (lever === null) {
    return null;
  }
  const total = formatDollarChange(-lever.mean);
  return (
    <Text variant="content-compact">
      {plural(lever.failingAssets, {
        one: `Fixing the failing asset: ${total}. Every row is a misconfiguration of that one asset, which one fix covers.`,
        other: `Fixing all # failing assets: ${total}. Each fix is about 1/# of that, and the shares do not add up exactly.`,
      })}
    </Text>
  );
};

/** What breaks the tie between two equal shares, in the order it is read. */
const DataValueCell: FunctionComponent<{ dataValue: PriorityMisconfiguration['dataValue'] }> = ({ dataValue }) => {
  const confidentiality = dataValue.confidentiality === null ? t`Not set` : securityNeedLabel(dataValue.confidentiality);
  const years = dataValue.sensitivityLifetimeYears === null ? null : formatNumber(dataValue.sensitivityLifetimeYears);
  const scenarios = plural(dataValue.scenarioCount, { one: 'In # harvest scenario', other: 'In # harvest scenarios' });
  return (
    <div className="flex flex-col items-start gap-0.5">
      <span><Trans>Confidentiality: {confidentiality}</Trans></span>
      <Text variant="content-caption" className="text-default-secondary">
        {years === null ? <Trans>Sensitive forever</Trans> : <Trans>Sensitive for {years} years</Trans>}
      </Text>
      <Text variant="content-caption" className="text-default-secondary">{scenarios}</Text>
    </div>
  );
};

const ThirdPartyGainCell: FunctionComponent<{ fix: ThirdPartyFix, aleMean: number | null }> = ({ fix, aleMean }) => {
  const { lever, olderThanHeadline } = fix;
  if (lever.state !== 'amount') {
    return <UnpricedGain gain={lever} />;
  }
  return (
    <div className="flex flex-col items-start gap-1">
      <AleReductionFigure mean={lever.mean} p10={lever.p10} p90={lever.p90} baselineAle={aleMean} />
      {olderThanHeadline && <OlderThanAleChip />}
    </div>
  );
};

/** Per third party, its endpoints carrying the scenario's data that fail the check, and what the scenario gains if it fixed them all. */
const AskTheThirdParty: FunctionComponent<{ thirdParties: Array<ThirdPartyFix>, aleMean: number | null }> = ({ thirdParties, aleMean }) => {
  const unnamedAsset = t`Unnamed asset`;
  const columns: Array<ColumnDefWithOptionsHeader<ThirdPartyFix, unknown>> = [
    {
      id: 'thirdParty',
      header: t`Third party`,
      size: 220,
      cell: ({ row }): ReactElement => <span className="font-medium">{row.original.thirdPartyName}</span>,
    },
    {
      id: 'endpoints',
      header: t`Failing endpoints`,
      size: 300,
      cell: ({ row }): ReactElement => (
        <span>{row.original.endpoints.map((endpoint) => assetNameText(endpoint, unnamedAsset)).join(', ')}</span>
      ),
    },
    {
      id: 'gain',
      header: t`Gain if the third party fixes them`,
      size: 260,
      cell: ({ row }): ReactElement => <ThirdPartyGainCell fix={row.original} aleMean={aleMean} />,
    },
  ];
  return (
    <div className="flex flex-col gap-2">
      <Text as="h3" variant="title-xs"><Trans>Ask the third party</Trans></Text>
      <Text variant="content-compact" className="text-default-secondary">
        <Trans>A third party's endpoints carrying this scenario's data are theirs to fix, not yours: each gain is the annual loss the scenario would lose if that third party fixed every one of its endpoints failing the check.</Trans>
      </Text>
      <DataPageLayout data={thirdParties} columns={columns} isLoading={false} storageKey="riskScenarioAskTheThirdParty" enableSorting={false} hideToolbar />
    </div>
  );
};

/**
 * The misconfigurations on the tenant's own assets carrying a harvest now, decrypt later scenario's
 * data, largest "fix this asset" gain first, then the third parties to ask. Nothing for a scenario of
 * another outcome.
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
      size: 260,
      cell: ({ row }): ReactElement => <span>{misconfigurationLabel(row.original.kind, row.original.port)}</span>,
    },
    {
      id: 'asset',
      header: t`Supporting Asset`,
      size: 240,
      cell: ({ row }): ReactElement => <AssetName name={row.original.name} derivedName={row.original.derivedName} className="font-medium" />,
    },
    {
      id: 'gain',
      header: t`Fix gain (share)`,
      size: 260,
      cell: ({ row }): ReactElement => <GainCell finding={row.original} aleMean={data?.aleMean ?? null} />,
    },
    {
      id: 'dataValue',
      header: t`Data it carries`,
      size: 220,
      cell: ({ row }): ReactElement => <DataValueCell dataValue={row.original.dataValue} />,
    },
  ];

  const thirdParties: Array<ThirdPartyFix> = (data?.thirdParties ?? []).map((fix) => ({ ...fix, id: fix.thirdPartyId }));

  return (
    <SectionCard
      title={t`Misconfigurations to fix first`}
      headerAction={(
        <InfoTooltip label={t`How these findings are ordered`} side="bottom">
          <span><Trans>The misconfigurations on your own assets transmitting or storing this scenario's data. A third party's endpoints are theirs to fix and are listed apart.</Trans></span>
          <span><Trans>Each gain is the asset's share of the lever of fixing every one of your assets failing the check: the lever divided by the number of failing assets, so equal for each.</Trans></span>
          <span><Trans>Between equal gains, the asset carrying the most valuable data comes first: the highest confidentiality need of the primary assets it transmits or stores, then their longest sensitivity lifetime, then the number of harvest scenarios it counts in.</Trans></span>
          <span><Trans>A misconfiguration of an asset that already negotiates hybrid post-quantum key exchange comes last, with no gain: the check's verdict is what the risk reads, and fixing it does not change it.</Trans></span>
        </InfoTooltip>
      )}
      contentClassName="flex flex-col gap-4"
    >
      {isLoading || !data ? (
        <SkeletonGroup label={t`Loading`} loading className="flex flex-col gap-3">
          <Skeleton className="h-24 w-full" />
        </SkeletonGroup>
      ) : (
        <>
          {data.findings.length === 0 ? (
            <Text variant="content-compact" className="text-default-secondary">
              <Trans>None of your assets transmitting or storing this scenario's data has a misconfiguration.</Trans>
            </Text>
          ) : (
            <>
              <CommonLeverLine findings={data.findings} />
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
            </>
          )}
          {thirdParties.length > 0 && <AskTheThirdParty thirdParties={thirdParties} aleMean={data.aleMean} />}
        </>
      )}
    </SectionCard>
  );
};
