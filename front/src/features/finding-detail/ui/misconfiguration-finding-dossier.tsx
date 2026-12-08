import { Button, Chip, HeroStat, Icon, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { UNRECOGNISED_LINE_KIND } from '@app/module/client';
import { Link, linkOptions, Outlet, useParams } from '@tanstack/react-router';
import { skipToken, useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import type { FixGainTotal, MisconfigurationTarget } from '../misconfiguration-reading-utils';
import { EntityHero, isOpenableCount, KpiTile, RouteTabs, TooltipHint, TooltipHintProvider } from '../../../components/shared';
import { AssetName } from '../../../components/shared/asset-name';
import { useTRPC } from '../../../lib';
import { formatDollar, formatDollarChange, getAssetCategoryLabel } from '../../../utils';
import { assetNameDisplay } from '../../../utils/asset-name-utils';
import { formatNumber } from '../../../utils/format-number';
import { stateDurationLabel } from '../../finding-score';
import { SourceStack } from '../../integrations/components/source-stack';
import { hasLiveConnectorSource } from '../../supporting-assets/connectors-utils';
import { getFindingStateSince } from '../../supporting-assets/finding-dates-utils';
import { causeFacts } from '../finding-cause-utils';
import { fixGainTotalOf, rerunLinkOf, testLinksOf, testReadingOf } from '../misconfiguration-reading-utils';
import { MISCONFIGURATION_FLAW_KIND, misconfigurationKindLabel, noEngineEffectLabel, unrecognisedLinesText } from '../misconfiguration-vocabulary';
import { EvidenceStateChip } from './finding-chips';
import { FindingStateActions } from './finding-state-actions';

const FINDING_ROUTE = '/$tenantId/{-$organizationId}/findings/$evidenceId';

/** Where the hero's fix gain reading opens the Overview tab. */
export const FIX_GAINS_ANCHOR = 'fix-gains';

const CapabilityLabel: FunctionComponent<{ capability: { externalId: string, name: string } }> = ({ capability }) => (
  <span>
    <span className="font-content-code">{capability.externalId}</span>
    {' '}
    {capability.name}
  </span>
);

export const fixGainValue = (total: FixGainTotal): string => {
  switch (total.state) {
    case 'amount': {
      const amount = formatDollarChange(-total.mean);
      return t`${amount} per year`;
    }
    case 'zero': return formatDollar(0);
    case 'none-failing': return t`Not priced`;
    case 'not-computed': return t`Not computed`;
    case 'none': return t`None`;
  }
};

const fixGainCaption = (total: FixGainTotal): string => (total.state === 'amount'
  ? plural(total.scenarios, { one: 'Fix gain, # scenario', other: 'Fix gain, # scenarios' })
  : t`Fix gain`);

export const CountsAgainstStat: FunctionComponent<{ tenantId: string, target: MisconfigurationTarget | null | undefined }> = ({ tenantId, target }) => {
  if (target === undefined) {
    return null;
  }
  if (target === null) {
    return <HeroStat icon="shield" value={t`Nothing`} label={t`Counts against`} />;
  }
  return (
    <HeroStat asChild icon="shield" value={<CapabilityLabel capability={target.capability} />} label={t`Counts against`}>
      <Link
        to="/$tenantId/{-$organizationId}/controls/$controlId"
        params={{ tenantId, controlId: target.capability.id }}
      />
    </HeroStat>
  );
};

interface MisconfigurationFindingDossierProps {
  evidenceId: string,
  tenantId: string,
  check: MisconfigurationCheck,
  kind: MisconfigurationKind,
}

/**
 * The misconfiguration finding page, laid out as the CVE finding's: triage in the hero, the evidence
 * under the tabs. It carries no score: the control it counts against carries the risk.
 */
export const MisconfigurationFindingDossier: FunctionComponent<MisconfigurationFindingDossierProps> = ({ evidenceId, tenantId, check, kind }) => {
  const trpc = useTRPC();
  const { organizationId } = useParams({ strict: false });
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  const { data: unique } = useQuery(trpc.findingScore.getUniqueMisconfigurationFinding.queryOptions({ check, kind, organizationId: organizationId ?? null }));
  const { data: connectorsStatus } = useQuery(trpc.integrations.getConnectorsStatus.queryOptions());
  const { data: targets } = useQuery(trpc.measurementRules.getMisconfigurationTargets.queryOptions({ check, kind }));
  const { data: gains } = useQuery(trpc.crqIndicators.getFixAssetGains.queryOptions(
    // Only a measured control's check has a lever to fix: an OpenAEV weakness measures none.
    finding === undefined || finding === null || check !== 'tls-pqc' ? skipToken : { supportingAssetId: finding.supportingAssetId, checkName: check, kind },
  ));

  if (!finding) {
    return null;
  }
  const latest = finding.history.at(-1);
  const state = finding.currentState ?? 'applicable';
  // Sources come back oldest-first, so the one shown does not change between two identical requests.
  const primarySource = finding.sources.at(0) ?? null;
  const rerunLink = rerunLinkOf(testLinksOf(finding, connectorsStatus?.openaev.url ?? null));
  // An unrecognised line keeps its endpoint: it carries no port the page could name apart.
  const reading = primarySource?.reason ? (kind === UNRECOGNISED_LINE_KIND ? unrecognisedLinesText(primarySource.reason) : testReadingOf(primarySource.reason)) : null;
  const counted = targets === undefined ? null : targets.length > 0;
  const port = finding.misconfigurationPort;
  const subtitle = reading === null || reading === '' ? null : (port === null ? reading : t`${reading} (port ${port})`);
  const misconfiguration = finding.misconfigurationDetail ?? misconfigurationKindLabel(kind);
  const sources = finding.sources.flatMap((source) => (source.source ? [source.source] : []));
  const categoryLabel = finding.assetCategoryId === null ? null : getAssetCategoryLabel(finding.assetCategoryId);
  const gainTotal = gains === undefined ? null : fixGainTotalOf(gains);
  // The unique finding counts this asset while its finding is applicable.
  const otherImpactedAssetCount = unique === undefined ? null : Math.max(0, unique.affectedAssetCount - (state === 'applicable' ? 1 : 0));
  const otherAssetsLabel = otherImpactedAssetCount === null ? '' : plural(otherImpactedAssetCount, { one: 'other impacted asset', other: 'other impacted assets' });

  const tabs = [
    { key: 'overview', label: t`Overview`, linkOption: linkOptions({ from: FINDING_ROUTE, to: 'overview' }) },
    { key: 'activity', label: t`Activity`, linkOption: linkOptions({ from: FINDING_ROUTE, to: 'activity' }) },
    { key: 'events', label: t`Events`, linkOption: linkOptions({ from: FINDING_ROUTE, to: 'events' }) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <EntityHero
        kindIcon="sliders-horizontal"
        overline={t`Misconfiguration`}
        title={assetNameDisplay({ name: finding.assetName, derivedName: finding.assetDerivedName }).kind === 'unnamed' ? misconfiguration : (
          // One message rather than two names around a translated preposition: the pair reads in
          // its own order in a language that does not put the defect first.
          <Trans>
            {misconfiguration}
            {' '}
            <span className="font-content-base text-default-secondary">on</span>
            {' '}
            <AssetName name={finding.assetName} derivedName={finding.assetDerivedName} />
          </Trans>
        )}
        subtitle={subtitle === null && counted !== false ? undefined : (
          <span className="flex min-w-0 items-center gap-2">
            {subtitle !== null && (
              <TooltipHintProvider>
                <TooltipHint hint={subtitle}>
                  <Text as="span" variant="content-base" className="truncate text-default-secondary">{subtitle}</Text>
                </TooltipHint>
              </TooltipHintProvider>
            )}
            {counted === false && <Chip label={noEngineEffectLabel()} className="shrink-0" />}
          </span>
        )}
        actions={(
          <div className="flex items-center gap-2">
            {rerunLink !== null && (
              <Button priority="secondary" asChild>
                <a href={rerunLink} target="_blank" rel="noopener noreferrer">
                  {t`Rerun in OpenAEV`}
                  <Icon name="external-link" size={16} />
                </a>
              </Button>
            )}
            <FindingStateActions
              evidenceId={evidenceId}
              currentState={state}
              isManuallySet={latest !== undefined && causeFacts(latest.origin).decision}
              isConnectorBacked={hasLiveConnectorSource(finding.sources)}
              isHandAttached={finding.sources.length === 0}
            />
          </div>
        )}
      >
        <KpiTile
          icon="activity"
          tone={state === 'applicable' ? 'critical' : 'neutral'}
          caption={stateDurationLabel(state, getFindingStateSince(finding.history), { kind: MISCONFIGURATION_FLAW_KIND, latest: latest ?? null }) ?? t`State`}
          value={<EvidenceStateChip state={state} kind={MISCONFIGURATION_FLAW_KIND} origin={latest?.origin ?? null} dismissalType={latest?.dismissalType ?? null} />}
        />
        <HeroStat
          asChild
          icon="monitor"
          value={<AssetName name={finding.assetName} derivedName={finding.assetDerivedName} />}
          label={categoryLabel === null ? t`Asset` : t`${categoryLabel} asset`}
        >
          <Link
            to="/$tenantId/{-$organizationId}/assets/$supportingAssetId/overview"
            params={{ tenantId, supportingAssetId: finding.supportingAssetId }}
          />
        </HeroStat>
        <CountsAgainstStat tenantId={tenantId} target={targets === undefined ? undefined : targets.at(0) ?? null} />
        {gainTotal !== null && (
          <HeroStat
            asChild
            icon="arrow-down"
            severity={gainTotal.state === 'amount' ? 'low' : 'neutral'}
            value={fixGainValue(gainTotal)}
            label={fixGainCaption(gainTotal)}
          >
            <Link from={FINDING_ROUTE} to="overview" hash={FIX_GAINS_ANCHOR} resetScroll={false} />
          </HeroStat>
        )}
        {otherImpactedAssetCount !== null && (isOpenableCount(otherImpactedAssetCount)
          ? (
            <HeroStat asChild icon="layers" value={formatNumber(otherImpactedAssetCount)} label={otherAssetsLabel}>
              <Link
                to="/$tenantId/{-$organizationId}/findings/misconfiguration/$check/$kind/overview"
                params={(prev) => ({ ...prev, tenantId, check, kind })}
              />
            </HeroStat>
          )
          : <HeroStat icon="layers" value={formatNumber(otherImpactedAssetCount)} label={otherAssetsLabel} />)}
        <KpiTile
          isLast
          mark={<SourceStack sources={sources} />}
          caption={plural(sources.length, { one: '# source', other: '# sources' })}
        />
      </EntityHero>
      <RouteTabs tabs={tabs} />
      <Outlet />
    </div>
  );
};
