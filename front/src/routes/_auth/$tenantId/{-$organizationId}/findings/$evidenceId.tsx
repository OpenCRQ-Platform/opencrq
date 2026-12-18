import { t } from '@lingui/core/macro';
import { createFileRoute, linkOptions, notFound } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { CveFindingDossier, evidenceCheckRefOf, ExpectationFindingDossier, MisconfigurationFindingDossier } from '../../../../../features/finding-detail';
import { getFindingTitle } from '../../../../../features/supporting-assets/finding-title';
import { readByAddress, trpcClient, useTRPC } from '../../../../../lib';
import { EntityUnavailable } from '../../../../../components/layout';

/** A compliance check's definition name, which the finding itself does not carry. */
const checkTitleOf = async (finding: { checkName: string | null }): Promise<string | null> =>
  (finding.checkName === null ? null : (await trpcClient.findingScore.getUniqueMisconfigurationFinding.query({ checkName: finding.checkName }))?.name ?? null);

const FindingDetailLayout = () => {
  const trpc = useTRPC();
  const { evidenceId, tenantId, organizationId } = Route.useParams();
  const { finding: initialData } = Route.useLoaderData();
  const { data: finding } = useQuery(trpc.supportingAssets.getEvidenceDetail.queryOptions({ evidenceId }, { initialData }));

  if (!finding) {
    throw notFound();
  }

  if (finding.cveId !== null) {
    return <CveFindingDossier evidenceId={evidenceId} tenantId={tenantId} cveId={finding.cveId} />;
  }
  const checkRef = evidenceCheckRefOf(finding);
  if (checkRef !== null) {
    return <MisconfigurationFindingDossier evidenceId={evidenceId} tenantId={tenantId} checkRef={checkRef} />;
  }
  return <ExpectationFindingDossier evidenceId={evidenceId} tenantId={tenantId} organizationId={organizationId ?? null} />;
};

const FindingNotFound = () => (
  <EntityUnavailable
    title={t`Finding unavailable`}
    description={t`This finding has been deleted or is no longer accessible.`}
    listLabel={t`See all findings`}
    listLink={linkOptions({ from: '/$tenantId/{-$organizationId}/findings/$evidenceId', to: '..' })}
  />
);

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/$evidenceId')({
  loader: async ({ params }) => {
    const finding = await readByAddress(trpcClient.supportingAssets.getEvidenceDetail.query({ evidenceId: params.evidenceId }));
    if (!finding) {
      throw notFound();
    }
    return { finding, crumb: getFindingTitle({ ...finding, checkTitle: await checkTitleOf(finding) }) };
  },
  component: FindingDetailLayout,
  notFoundComponent: FindingNotFound,
});
