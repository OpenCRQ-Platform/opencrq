import { t } from '@lingui/core/macro';
import type { MisconfigurationCheck } from '@app/module/client';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { ComponentProps } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { CHECK_RUNS_LIMIT, CheckRunHistoryCard, FindingActivityCard, FindingHistoryCard, FindingSourcesCard, misconfigurationFlawKind } from '../../../../../../features/finding-detail';
import { buildLinks } from '../../../../../../features/supporting-assets/connectors-utils';
import { useTRPC } from '../../../../../../lib';

type FindingDetail = NonNullable<inferRouterOutputs<TRPCRouter>['supportingAssets']['getEvidenceDetail']>;

/** A check logs every run: its history is the runs, not the source reports. */
const CheckActivityTab = ({ evidenceId, check, history, sources }: {
  evidenceId: string,
  check: MisconfigurationCheck,
  history: FindingDetail['history'],
  sources: ComponentProps<typeof FindingSourcesCard>['sources'],
}) => {
  const trpc = useTRPC();
  const { data: runs } = useQuery(trpc.supportingAssets.listEvidenceRuns.queryOptions({ evidenceId, limit: CHECK_RUNS_LIMIT }));
  return (
    <div className="flex flex-col gap-5">
      <FindingActivityCard history={history} kind={misconfigurationFlawKind(check)} />
      {sources.length > 0 && <FindingSourcesCard sources={sources} />}
      <CheckRunHistoryCard runs={runs} complete={runs !== undefined && runs.length < CHECK_RUNS_LIMIT} />
    </div>
  );
};

const FindingActivityTab = () => {
  const trpc = useTRPC();
  const { evidenceId } = Route.useParams();
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  const { data: connectorsStatus } = useQuery(trpc.integrations.getConnectorsStatus.queryOptions());

  if (!finding) {
    return null;
  }
  if (finding.expectationType !== null) {
    return <FindingActivityCard history={finding.history} kind="technique" />;
  }

  const sourcesWithLinks = finding.sources.map((source) => ({
    ...source,
    sourceFindingId: source.externalReference ?? source.sourceFindingId ?? null,
    sourceFindingUrl: buildLinks({
      connectorSource: source.source,
      sourceScenarioId: finding.sourceScenarioId,
      sourceSimulationId: finding.sourceSimulationId,
      sourceInjectId: finding.sourceInjectId,
      sourceFindingId: source.sourceFindingId,
      externalReference: source.externalReference,
      openaevUrl: connectorsStatus?.openaev.url ?? null,
      openaevTenantId: source.openaevTenantId,
    }).finding ?? null,
  }));

  if (finding.misconfigurationCheck !== null) {
    return <CheckActivityTab evidenceId={evidenceId} check={finding.misconfigurationCheck} history={finding.history} sources={sourcesWithLinks} />;
  }

  return (
    <div className="flex flex-col gap-5">
      <FindingActivityCard history={finding.history} />
      {sourcesWithLinks.length > 0 && <FindingSourcesCard sources={sourcesWithLinks} />}
      <FindingHistoryCard
        history={finding.history}
        sources={finding.sources}
        // A history row carries no connector id, so it cannot honestly be branded with any one
        // source's name or icon when several report the finding — neutral attribution throughout.
        connectorName={t`Automatic control`}
      />
    </div>
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/$evidenceId/activity')({
  loader: () => ({ crumb: t`Activity` }),
  component: FindingActivityTab,
});
