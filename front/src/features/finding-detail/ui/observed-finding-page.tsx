import { Chip, Icon, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { causeFacts } from '../finding-cause-utils';
import { getFindingTitle } from '../../supporting-assets/finding-title';
import { CardField, DetailPageLayout, InfoField, SectionCard } from '../../../components/shared';
import { stateDurationLabel } from '../../finding-score';
import { dismissedStateLabel } from '../dismissal-vocabulary';
import { FindingActivityChart } from '../../supporting-assets/components/finding-activity-chart';
import { buildLinks, hasLiveConnectorSource } from '../../supporting-assets/connectors-utils';
import { getFindingFirstSeen, getFindingStateSince } from '../../supporting-assets/finding-dates-utils';
import { AssetName } from '../../../components/shared/asset-name';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useTRPC } from '../../../lib';
import { formatDateTime, getExpectationTypeLabel } from '../../../utils';
import { FindingStateActions } from './finding-state-actions';
import { FindingStateHistory } from './finding-state-history';

interface ObservedFindingPageProps {
  evidenceId: string,
  tenantId: string,
}

/** The finding page of a technique expectation a test observed: one scroll, no tabs, no finding score. */
export const ObservedFindingPage: FunctionComponent<ObservedFindingPageProps> = ({ evidenceId, tenantId }) => {
  const trpc = useTRPC();
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  // Sources come back oldest-first, so the one shown does not change between two identical requests.
  const primarySource = finding?.sources.at(0) ?? null;
  const isOpenAevEvidence = primarySource?.source === 'openaev';
  const { data: connectorsStatus } = useQuery(trpc.integrations.getConnectorsStatus.queryOptions());
  const openaevUrl = isOpenAevEvidence ? (connectorsStatus?.openaev.url ?? null) : null;

  if (!finding) {
    return null;
  }

  const findingTitle = getFindingTitle(finding);

  const current = finding.currentState ?? 'applicable';
  const latest = finding.history.at(-1);
  const isManuallySet = latest !== undefined && causeFacts(latest.origin).decision;

  const source = primarySource !== null
    ? (primarySource.source ?? t`Connector`)
    : t`Manual`;
  const links = buildLinks({
    connectorSource: primarySource?.source ?? null,
    sourceScenarioId: finding.sourceScenarioId,
    sourceSimulationId: finding.sourceSimulationId,
    sourceInjectId: finding.sourceInjectId,
    sourceFindingId: primarySource?.sourceFindingId ?? null,
    externalReference: primarySource?.externalReference ?? null,
    openaevUrl,
    openaevTenantId: primarySource?.openaevTenantId ?? null,
  });

  const techniqueExternalId = finding.mitreTechniqueExternalId;
  // The latest of every test the finding's sources sent, which the sync advances on each of them.
  const lastSeen = finding.evaluatedAt;
  const firstSeen = getFindingFirstSeen(finding.history);
  const stateDuration = stateDurationLabel(current, getFindingStateSince(finding.history), { kind: 'technique', latest: latest ?? null });

  return (
    <DetailPageLayout
      title={findingTitle}
      actions={
        <div className="flex items-center gap-2">
          <FindingStateActions
            evidenceId={evidenceId}
            currentState={current}
            isManuallySet={isManuallySet}
            isConnectorBacked={hasLiveConnectorSource(finding.sources)}
            isHandAttached={finding.sources.length === 0}
          />
        </div>
      }
    >
      <div className="flex flex-col gap-6">
        <SectionCard title={t`Information`}>
          <CardField title={finding.cveId ? t`CVE ID` : t`MITRE technique`}>
            <p>
              {finding.cveId ? (
                <Link
                  to="/$tenantId/{-$organizationId}/findings/cve/$cveId"
                  params={{ tenantId, cveId: finding.cveId }}
                  className="font-mono text-filigran-brand-primary underline-offset-4 hover:underline"
                >
                  {finding.cveId}
                </Link>
              ) : techniqueExternalId === null ? (
                finding.mitreTechniqueName ?? <EmptyValue />
              ) : (
                <Link
                  to="/$tenantId/{-$organizationId}/settings/taxonomies/mitre-attack/techniques/$techniqueExternalId"
                  params={{ tenantId, techniqueExternalId }}
                  className="text-filigran-brand-primary underline-offset-4 hover:underline"
                >
                  {techniqueExternalId}
                  {finding.mitreTechniqueName ? ` — ${finding.mitreTechniqueName}` : ''}
                </Link>
              )}
            </p>
          </CardField>

          <CardField title={t`Asset`}>
            <p>
              <Link
                to="/$tenantId/{-$organizationId}/assets/$supportingAssetId/overview"
                params={{ tenantId, supportingAssetId: finding.supportingAssetId }}
                className="text-filigran-brand-primary underline-offset-4 hover:underline"
              >
                <AssetName name={finding.assetName} derivedName={finding.assetDerivedName} />
              </Link>
            </p>
          </CardField>

          {(finding.expectationType || finding.securityPlatformType) && (
            <div className="grid grid-cols-2 gap-x-8">
              {finding.expectationType && (
                <InfoField title={t`Detection type`} value={getExpectationTypeLabel(finding.expectationType)} />
              )}
              {finding.securityPlatformType && (
                <InfoField title={t`Platform`} value={finding.securityPlatformType} />
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-x-8">
            <InfoField title={t`Source`} value={source} />
            <InfoField title={t`Reported by`} value={finding.userName ?? undefined} />
          </div>

          {(firstSeen || lastSeen) && (
            <div className="grid grid-cols-2 gap-x-8">
              {firstSeen && <InfoField title={t`First Seen`} value={formatDateTime(firstSeen)} />}
              {lastSeen && <InfoField title={t`Last Seen`} value={formatDateTime(lastSeen)} />}
            </div>
          )}

          {(finding.sourceScenarioId || finding.sourceSimulationId || finding.sourceInjectId || primarySource?.sourceFindingId) && (
            <div className="grid grid-cols-2 gap-x-8 gap-y-6">
              {finding.sourceScenarioId && (
                <CardField title={t`Scenario ID`}>
                  {links.scenario ? (
                    <a
                      href={links.scenario}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="flex items-center gap-1.5 text-filigran-brand-primary underline-offset-4 hover:underline"
                    >
                      <Icon name="external-link" size={16} className="shrink-0" />
                      {finding.sourceScenarioId}
                    </a>
                  ) : (
                    <p>{finding.sourceScenarioId}</p>
                  )}
                </CardField>
              )}
              {finding.sourceSimulationId && (
                <CardField title={t`Simulation ID`}>
                  {links.simulation ? (
                    <a
                      href={links.simulation}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="flex items-center gap-1.5 text-filigran-brand-primary underline-offset-4 hover:underline"
                    >
                      <Icon name="external-link" size={16} className="shrink-0" />
                      {finding.sourceSimulationId}
                    </a>
                  ) : (
                    <p>{finding.sourceSimulationId}</p>
                  )}
                </CardField>
              )}
              {finding.sourceInjectId && (
                <CardField title={t`Source inject ID`}>
                  {links.inject ? (
                    <a
                      href={links.inject}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="flex items-center gap-1.5 text-filigran-brand-primary underline-offset-4 hover:underline"
                    >
                      <Icon name="external-link" size={16} className="shrink-0" />
                      {finding.sourceInjectId}
                    </a>
                  ) : (
                    <p>{finding.sourceInjectId}</p>
                  )}
                </CardField>
              )}
              {primarySource?.sourceFindingId && (
                <CardField title={t`Source finding ID`}>
                  {links.finding ? (
                    <a
                      href={links.finding}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="flex items-center gap-1.5 text-filigran-brand-primary underline-offset-4 hover:underline"
                    >
                      <Icon name="external-link" size={16} className="shrink-0" />
                      {primarySource.sourceFindingId}
                    </a>
                  ) : (
                    <p>{primarySource.sourceFindingId}</p>
                  )}
                </CardField>
              )}
            </div>
          )}

          <CardField title={t`State`}>
            <div className="flex items-center gap-2">
              {finding.currentState === 'dismissed'
                ? <Chip label={dismissedStateLabel({ kind: 'technique', origin: latest?.origin, dismissalType: latest?.dismissalType })} />
                : <Chip label={t`Applicable`} />}
              {stateDuration !== null && (
                <Text as="span" variant="content-compact" className="text-default-secondary">{stateDuration}</Text>
              )}
              {isManuallySet && (
                <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>Set by user</Trans></Text>
              )}
            </div>
          </CardField>
        </SectionCard>

        <SectionCard title={t`State evolution`}>
          <Text variant="content-compact" className="text-default-secondary">{t`Finding state over the last year`}</Text>
          <FindingActivityChart history={finding.history} kind="technique" />
        </SectionCard>

        <FindingStateHistory history={finding.history} kind="technique" connectorName={source} />
      </div>
    </DetailPageLayout>
  );
};
