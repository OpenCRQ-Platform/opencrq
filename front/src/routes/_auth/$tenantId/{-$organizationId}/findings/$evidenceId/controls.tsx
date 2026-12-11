import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { FindingControlsCard, MisconfigurationControlsCard } from '../../../../../../features/finding-detail';
import { useTRPC } from '../../../../../../lib';

const ScoredFindingControls = ({ evidenceId, tenantId, supportingAssetId }: { evidenceId: string, tenantId: string, supportingAssetId: string }) => {
  const trpc = useTRPC();
  const { data: scored } = useQuery(trpc.findingScore.getFindingScoreBreakdown.queryOptions({ evidenceId }));

  if (!scored) {
    return null;
  }

  return (
    <FindingControlsCard
      mitigations={scored.columns.mitigations}
      techniqueTests={scored.columns.techniqueTests}
      uncoveredTechniqueExternalIds={scored.columns.uncoveredTechniqueExternalIds}
      categoryId={scored.assetCategoryId}
      tenantId={tenantId}
      supportingAssetId={supportingAssetId}
    />
  );
};

const FindingControlsTab = () => {
  const trpc = useTRPC();
  const { evidenceId, tenantId } = Route.useParams();
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));
  if (!finding) {
    return null;
  }
  if (finding.misconfigurationCheck !== null && finding.misconfigurationKind !== null) {
    return <MisconfigurationControlsCard evidenceId={evidenceId} tenantId={tenantId} check={finding.misconfigurationCheck} kind={finding.misconfigurationKind} />;
  }
  return <ScoredFindingControls evidenceId={evidenceId} tenantId={tenantId} supportingAssetId={finding.supportingAssetId} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/$evidenceId/controls')({
  loader: () => ({ crumb: t`Controls` }),
  component: FindingControlsTab,
});
