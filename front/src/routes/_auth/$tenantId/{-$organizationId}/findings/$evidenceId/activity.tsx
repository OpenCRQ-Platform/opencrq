import { t } from '@lingui/core/macro';
import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { CHECK_RUNS_LIMIT, CheckRunHistoryCard, FindingActivityCard, FindingHistoryCard, isPostedWeakness, misconfigurationFlawKind } from '../../../../../../features/finding-detail';
import { useTRPC } from '../../../../../../lib';

type FindingDetail = NonNullable<inferRouterOutputs<TRPCRouter>['supportingAssets']['getEvidenceDetail']>;

/** A check logs every run: its history is the runs, not the source reports. */
const CheckActivityTab = ({ evidenceId, check, kind, history }: {
  evidenceId: string,
  check: MisconfigurationCheck,
  kind: MisconfigurationKind,
  history: FindingDetail['history'],
}) => {
  const trpc = useTRPC();
  const { data: runs } = useQuery(trpc.supportingAssets.listEvidenceRuns.queryOptions({ evidenceId, limit: CHECK_RUNS_LIMIT }));
  return (
    <div className="flex flex-col gap-5">
      <FindingActivityCard history={history} kind={misconfigurationFlawKind(check, kind)} />
      <CheckRunHistoryCard runs={runs} complete={runs !== undefined && runs.length < CHECK_RUNS_LIMIT} />
    </div>
  );
};

const FindingActivityTab = () => {
  const trpc = useTRPC();
  const { evidenceId } = Route.useParams();
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));

  if (!finding) {
    return null;
  }
  if (finding.expectationType !== null) {
    return <FindingActivityCard history={finding.history} kind="technique" />;
  }

  if (finding.misconfigurationCheck !== null && finding.misconfigurationKind !== null && !isPostedWeakness(finding.misconfigurationCheck)) {
    return <CheckActivityTab evidenceId={evidenceId} check={finding.misconfigurationCheck} kind={finding.misconfigurationKind} history={finding.history} />;
  }

  return (
    <div className="flex flex-col gap-5">
      <FindingActivityCard history={finding.history} />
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
