import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { FindingStateHistory, MISCONFIGURATION_FLAW_KIND } from '../../../../../../features/finding-detail';
import { ScoreHistoryEvents } from '../../../../../../features/finding-score';
import { useTRPC } from '../../../../../../lib';

const FindingEventsTab = () => {
  const trpc = useTRPC();
  const { evidenceId } = Route.useParams();
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  if (!finding) {
    return null;
  }
  if (finding.misconfigurationKind !== null) {
    // Sources come back oldest-first, so the name shown does not change between two identical requests.
    const connectorName = finding.sources.at(0)?.source ?? (finding.sources.length === 0 ? t`Manual` : t`Connector`);
    return <FindingStateHistory history={finding.history} kind={MISCONFIGURATION_FLAW_KIND} connectorName={connectorName} />;
  }
  return <ScoreHistoryEvents evidenceId={evidenceId} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/$evidenceId/events')({
  loader: () => ({ crumb: t`Events` }),
  component: FindingEventsTab,
});
