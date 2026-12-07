import { Button, Chip, HeroStat, Icon, Text } from '@filigran/design-system';
import type { IconName } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { ExpectationType } from '@app/module/client';
import { Link, linkOptions, Outlet } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import type { ExpectationFindingReading, TestExpectation } from '../expectation-reading-utils';
import { EntityHero, isOpenableCount, KpiTile, RouteTabs, TooltipHint, TooltipHintProvider } from '../../../components/shared';
import { AssetName } from '../../../components/shared/asset-name';
import { useTRPC } from '../../../lib';
import { formatDate, getAssetCategoryLabel, getExpectationTypeLabel } from '../../../utils';
import { assetNameDisplay } from '../../../utils/asset-name-utils';
import { formatNumber } from '../../../utils/format-number';
import { stateDurationLabel } from '../../finding-score';
import { SourceStack } from '../../integrations/components/source-stack';
import { buildLinks, hasLiveConnectorSource } from '../../supporting-assets/connectors-utils';
import { getFindingStateSince } from '../../supporting-assets/finding-dates-utils';
import { causeFacts } from '../finding-cause-utils';
import { countedControlOf, currentExpectationOf } from '../expectation-reading-utils';
import { expectationOutcomeLabel, expectationResultLabel } from '../expectation-vocabulary';
import { rerunLinkOf } from '../misconfiguration-reading-utils';
import { EvidenceStateChip } from './finding-chips';
import { FindingStateActions } from './finding-state-actions';

const FINDING_ROUTE = '/$tenantId/{-$organizationId}/findings/$evidenceId';

const RESULT_ICON: Record<'held' | 'got_through' | 'none', IconName> = {
  held: 'circle-check',
  got_through: 'circle-x',
  none: 'circle-question-mark',
};

const RESULT_SEVERITY: Record<'held' | 'got_through' | 'none', 'low' | 'critical' | 'neutral'> = {
  held: 'low',
  got_through: 'critical',
  none: 'neutral',
};

const ResultTile: FunctionComponent<{ expectationType: ExpectationType, result: TestExpectation['result'] }> = ({ expectationType, result }) => {
  const key = result === null ? 'none' : result.verdict;
  const typeLabel = getExpectationTypeLabel(expectationType);
  const measuredOn = result?.measuredAt == null ? null : formatDate(result.measuredAt);
  return (
    <KpiTile
      icon={RESULT_ICON[key]}
      tone={RESULT_SEVERITY[key]}
      value={<Chip severity={RESULT_SEVERITY[key]} label={expectationResultLabel(expectationType, result?.verdict ?? null)} />}
      caption={measuredOn === null ? typeLabel : t`${typeLabel}, ${measuredOn}`}
    />
  );
};

const CountsAgainstStat: FunctionComponent<{ tenantId: string, reading: ExpectationFindingReading | null | undefined }> = ({ tenantId, reading }) => {
  if (reading === undefined) {
    return null;
  }
  const control = reading === null ? null : countedControlOf(reading.controls);
  if (control === null) {
    return <HeroStat icon="shield" value={t`Nothing`} label={t`Counts against`} />;
  }
  return (
    <HeroStat
      asChild
      icon="shield"
      value={(
        <span>
          <span className="font-content-code">{control.externalId}</span>
          {' '}
          {control.name}
        </span>
      )}
      label={t`Counts against`}
    >
      <Link to="/$tenantId/{-$organizationId}/controls/$controlId" params={{ tenantId, controlId: control.capabilityId }} />
    </HeroStat>
  );
};

const OtherAssetsStat: FunctionComponent<{ count: number, techniqueExternalId: string | null, expectationType: ExpectationType }> = ({
  count,
  techniqueExternalId,
  expectationType,
}) => {
  const label = plural(count, { one: 'other impacted asset', other: 'other impacted assets' });
  if (!isOpenableCount(count) || techniqueExternalId === null) {
    return <HeroStat icon="layers" value={formatNumber(count)} label={label} />;
  }
  return (
    <HeroStat asChild icon="layers" value={formatNumber(count)} label={label}>
      <Link
        to="/$tenantId/{-$organizationId}/findings/technique/$externalId/$expectationType"
        params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', externalId: techniqueExternalId, expectationType })}
      />
    </HeroStat>
  );
};

interface ExpectationFindingDossierProps {
  evidenceId: string,
  tenantId: string,
  organizationId: string | null,
}

/**
 * The page of a technique expectation a test observed, laid out as the CVE finding's: triage in the
 * hero, the evidence under the tabs. It carries no score: the control it counts against carries the risk.
 */
export const ExpectationFindingDossier: FunctionComponent<ExpectationFindingDossierProps> = ({ evidenceId, tenantId, organizationId }) => {
  const trpc = useTRPC();
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  const { data: connectorsStatus } = useQuery(trpc.integrations.getConnectorsStatus.queryOptions());
  const { data: reading } = useQuery(trpc.controlValidation.getExpectationFindingReading.queryOptions({ evidenceId, organizationId }));

  if (!finding || finding.expectationType === null) {
    return null;
  }
  const { expectationType } = finding;
  const latest = finding.history.at(-1);
  const state = finding.currentState ?? 'applicable';
  // Sources come back oldest-first, so the one shown does not change between two identical requests.
  const primarySource = finding.sources.at(0) ?? null;
  const rerunLink = rerunLinkOf(buildLinks({
    connectorSource: primarySource?.source ?? null,
    sourceScenarioId: finding.sourceScenarioId,
    sourceSimulationId: finding.sourceSimulationId,
    sourceInjectId: finding.sourceInjectId,
    sourceFindingId: primarySource?.sourceFindingId ?? null,
    externalReference: primarySource?.externalReference ?? null,
    openaevUrl: connectorsStatus?.openaev.url ?? null,
    openaevTenantId: primarySource?.openaevTenantId ?? null,
  }));
  const current = reading == null ? null : currentExpectationOf(reading);
  const subtitle = reading === undefined ? null : expectationOutcomeLabel(expectationType, current?.result?.verdict ?? null);
  const sources = finding.sources.flatMap((source) => (source.source ? [source.source] : []));
  const categoryLabel = finding.assetCategoryId === null ? null : getAssetCategoryLabel(finding.assetCategoryId);
  const techniqueExternalId = finding.mitreTechniqueExternalId;
  const technique = (
    <span>
      {techniqueExternalId !== null && <span className="font-content-code">{techniqueExternalId}</span>}
      {techniqueExternalId !== null && finding.mitreTechniqueName !== null && ' '}
      {finding.mitreTechniqueName}
    </span>
  );

  const tabs = [
    { key: 'overview', label: t`Overview`, linkOption: linkOptions({ from: FINDING_ROUTE, to: 'overview' }) },
    { key: 'activity', label: t`Activity`, linkOption: linkOptions({ from: FINDING_ROUTE, to: 'activity' }) },
    { key: 'events', label: t`Events`, linkOption: linkOptions({ from: FINDING_ROUTE, to: 'events' }) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <EntityHero
        kindIcon="radar"
        overline={t`Technique finding`}
        title={assetNameDisplay({ name: finding.assetName, derivedName: finding.assetDerivedName }).kind === 'unnamed' ? technique : (
          // One message rather than two names around a translated preposition: the pair reads in
          // its own order in a language that does not put the technique first.
          <Trans>
            {technique}
            {' '}
            <span className="font-content-base text-default-secondary">on</span>
            {' '}
            <AssetName name={finding.assetName} derivedName={finding.assetDerivedName} />
          </Trans>
        )}
        subtitle={subtitle === null ? undefined : (
          <TooltipHintProvider>
            <TooltipHint hint={subtitle}>
              <Text as="span" variant="content-base" className="truncate text-default-secondary">{subtitle}</Text>
            </TooltipHint>
          </TooltipHintProvider>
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
        {reading != null && <ResultTile expectationType={expectationType} result={current?.result ?? null} />}
        <KpiTile
          icon="activity"
          tone={state === 'applicable' ? 'critical' : 'neutral'}
          caption={stateDurationLabel(state, getFindingStateSince(finding.history), { kind: 'technique', latest: latest ?? null }) ?? t`State`}
          value={<EvidenceStateChip state={state} kind="technique" origin={latest?.origin ?? null} dismissalType={latest?.dismissalType ?? null} />}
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
        <CountsAgainstStat tenantId={tenantId} reading={reading} />
        {reading != null && (
          <OtherAssetsStat
            count={reading.otherAffectedAssetCount}
            techniqueExternalId={techniqueExternalId}
            expectationType={expectationType}
          />
        )}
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
