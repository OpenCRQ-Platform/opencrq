import { Chip, Skeleton, SkeletonGroup, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { SectionCard } from '../../../../components/shared';
import { AssetName } from '../../../../components/shared/asset-name';
import { useTRPC } from '../../../../lib';
import { useTenant } from '../../../../providers/tenant-provider';
import { EMPTY_VALUE, getCvssSeverity } from '../../../../utils';
import { useCarrierMisconfigurationCounts } from '../../use-carrier-misconfiguration-counts';
import { carrierMisconfigurationsSentence } from '../carrier-misconfigurations-sentence';

const TOP_FINDINGS_LIMIT = 5;

const NO_FINDINGS = { critical: 0, high: 0, medium: 0, low: 0, none: 0, unscored: 0, kev: 0, dismissed: 0, total: 0 };

interface FindingsSummaryCardProps {
  riskScenarioId: string,
}

interface FindingsTabLink {
  to: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/findings',
  params: { tenantId: string, riskScenarioId: string },
}

/** A harvest scenario's misconfigurations to fix first are findings too, which a count of vulnerabilities alone would hide. */
const NoVulnerabilityFinding: FunctionComponent<{ riskScenarioId: string, findingsTabLink: FindingsTabLink }> = ({ riskScenarioId, findingsTabLink }) => {
  const { isLoading, counts } = useCarrierMisconfigurationCounts(riskScenarioId);
  if (isLoading) {
    return (
      <SkeletonGroup label={t`Loading`} loading>
        <Skeleton className="h-6 w-full" />
      </SkeletonGroup>
    );
  }
  if (counts === null) {
    return (
      <Text variant="content-compact" className="text-default-secondary">
        <Trans>No finding affects the assets in this scenario's blast radius.</Trans>
      </Text>
    );
  }
  return (
    <div className="flex flex-col items-start gap-2">
      <Text variant="content-compact" className="text-default-secondary">
        <Trans>No vulnerability finding affects the assets in this scenario's blast radius.</Trans>
      </Text>
      <Text variant="content-compact">{carrierMisconfigurationsSentence(counts)}</Text>
      <Link {...findingsTabLink} className="text-filigran-brand-primary hover:underline">
        <Text as="span" variant="content-compact"><Trans>View the misconfigurations to fix first</Trans></Text>
      </Link>
    </div>
  );
};

export const FindingsSummaryCard: FunctionComponent<FindingsSummaryCardProps> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const { tenantId } = useTenant();
  const { data, isError } = useQuery(trpc.riskScenarios.getFindingsSummaryForRiskScenario.queryOptions({
    riskScenarioId,
    topLimit: TOP_FINDINGS_LIMIT,
  }));

  const topFindings = data?.top ?? [];
  const { critical, high, medium, low, none, unscored, kev, dismissed, total } = data?.counts ?? NO_FINDINGS;

  const findingsTabLink = {
    to: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/findings',
    params: { tenantId, riskScenarioId },
  } as const;

  return (
    <SectionCard title={t`Top Findings`} cardClassName="h-full p-4">
      {data === undefined && !isError ? (
        <SkeletonGroup label={t`Loading`} loading className="flex flex-col gap-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-6 w-full" />
          ))}
        </SkeletonGroup>
      ) : isError ? (
        <Text variant="content-compact" className="text-feedback-error-primary">
          <Trans>Findings could not be loaded, so this is not a clean scenario.</Trans>
        </Text>
      ) : total === 0 ? (
        <NoVulnerabilityFinding riskScenarioId={riskScenarioId} findingsTabLink={findingsTabLink} />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <Chip severity="critical" label={t`Critical: ${critical}`} />
              <Chip severity="high" label={t`High: ${high}`} />
              <Chip severity="medium" label={t`Medium: ${medium}`} />
              <Chip severity="low" label={t`Low: ${low}`} />
              {none > 0 && <Chip label={t`None: ${none}`} />}
              {unscored > 0 && <Chip label={t`Unscored: ${unscored}`} />}
              <Chip severity="critical" label={t`KEV: ${kev}`} />
              <Chip label={t`Set aside or no longer reported: ${dismissed}`} />
            </div>
            <Link
              {...findingsTabLink}
              className="text-filigran-brand-primary hover:underline"
            >
              <Text as="span" variant="content-compact"><Trans>View findings</Trans></Text>
            </Link>
          </div>
          {topFindings.length === 0 ? (
            <Text variant="content-compact" className="text-default-secondary">
              <Trans>Every finding in this scenario's blast radius is set aside or no longer reported.</Trans>
            </Text>
          ) : (
            <ul className="divide-y">
              {topFindings.map((finding) => {
                const severity = getCvssSeverity(finding.cvss);
                const [firstThreat] = finding.exploitedBy;
                return (
                  <li key={finding.id}>
                    <Link
                      {...findingsTabLink}
                      className="flex items-center gap-3 py-2 hover:bg-elevation-hover transition-colors rounded-md"
                    >
                      <Chip
                        severity={severity ? severity.tone : 'neutral'}
                        className="w-20 justify-center shrink-0"
                        label={severity ? severity.label : EMPTY_VALUE}
                      />
                      <span className="font-mono font-medium shrink-0">{finding.cveId}</span>
                      <AssetName name={finding.supportingAssetName} derivedName={finding.supportingAssetDerivedName} className="text-default-secondary truncate" />
                      <span className="flex items-center gap-2 ml-auto shrink-0">
                        {firstThreat && (
                          <Text as="span" variant="content-compact" className="text-default-secondary">
                            {firstThreat.name}
                            {finding.exploitedBy.length > 1 && ` +${finding.exploitedBy.length - 1}`}
                          </Text>
                        )}
                        {finding.kev && (
                          <Chip severity="critical" label={t`KEV`} />
                        )}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </SectionCard>
  );
};
