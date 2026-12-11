import { t } from '@lingui/core/macro';
import { UNCLASSIFIED_ASSET_CATEGORY } from '@app/module/client';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { AttackSection, MisconfigurationTechniquesCard } from '../../../../../../features/finding-detail';
import { useTRPC } from '../../../../../../lib';
import { assetNameText } from '../../../../../../utils/asset-name-utils';

const CveAttackSection = ({ evidenceId, tenantId, cveId }: { evidenceId: string, tenantId: string, cveId: string }) => {
  const trpc = useTRPC();
  const { data: scored } = useQuery(trpc.findingScore.getFindingScoreBreakdown.queryOptions({ evidenceId }));

  if (!scored) {
    return null;
  }

  return (
    <AttackSection
      cveId={cveId}
      tenantId={tenantId}
      techniques={scored.columns.techniques}
      categoryId={scored.columns.reachability.categoryId}
      exposure={scored.columns.reachability.exposure}
    />
  );
};

const FindingAttackTab = () => {
  const trpc = useTRPC();
  const { evidenceId, tenantId } = Route.useParams();
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }));

  if (!finding) {
    return null;
  }
  if (finding.misconfigurationCheck !== null && finding.misconfigurationKind !== null) {
    return (
      <MisconfigurationTechniquesCard
        tenantId={tenantId}
        check={finding.misconfigurationCheck}
        kind={finding.misconfigurationKind}
        supportingAssetId={finding.supportingAssetId}
        categoryId={finding.assetCategoryId ?? UNCLASSIFIED_ASSET_CATEGORY}
        assetName={assetNameText({ name: finding.assetName, derivedName: finding.assetDerivedName }, t`Unnamed asset`)}
      />
    );
  }
  return finding.cveId ? <CveAttackSection evidenceId={evidenceId} tenantId={tenantId} cveId={finding.cveId} /> : null;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/$evidenceId/attack')({
  loader: () => ({ crumb: t`Attack` }),
  component: FindingAttackTab,
});
