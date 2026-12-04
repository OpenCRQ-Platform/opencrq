import { Skeleton, SkeletonGroup, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { SectionCard } from '../../../../components/shared';
import { ActivityGradeBadge, HiddenThreatsAlert, ThreatTypeBadge } from '../../../threats';
import { useTRPC } from '../../../../lib';
import { rankMostActiveThreats } from './most-active-threats-utils';

interface MostActiveThreatsCardProps {
  riskScenarioId: string,
}

const SKELETON_ROWS = 6;

export const MostActiveThreatsCard: FunctionComponent<MostActiveThreatsCardProps> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const { data, isLoading } = useQuery(trpc.threats.getRelevantForScenario.queryOptions({ scenarioId: riskScenarioId }));

  const items = data?.items ?? [];
  const topThreats = rankMostActiveThreats(items);

  return (
    <SectionCard title={t`Most Active Threats`} className="h-full" cardClassName="flex-1 p-4">
      <HiddenThreatsAlert />
      {isLoading ? (
        <SkeletonGroup loading label={t`Loading`} className="contents">
          {Array.from({ length: SKELETON_ROWS }).map((_, i) => (
            <div key={i} className="flex items-center justify-between">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-8" />
            </div>
          ))}
        </SkeletonGroup>
      ) : items.length === 0 ? (
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>No relevant threats identified yet.</Trans>
        </Text>
      ) : topThreats.length === 0 ? (
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>No relevant threat has a dated activity yet.</Trans>
        </Text>
      ) : (
        <ul className="flex flex-col gap-2">
          {topThreats.map((threat, index) => (
            <li key={threat.id} className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2">
                <Text as="span" variant="content-compact" className="text-default-secondary">{index + 1}</Text>
                <Link
                  from="/$tenantId/{-$organizationId}"
                  to="threat-center/threats/$threatId"
                  params={{ threatId: threat.id }}
                  className="truncate font-medium hover:underline"
                >
                  {threat.name}
                </Link>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <ThreatTypeBadge entityType={threat.entityType} />
                <ActivityGradeBadge lastObservedAt={threat.lastObservedAt} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
};
