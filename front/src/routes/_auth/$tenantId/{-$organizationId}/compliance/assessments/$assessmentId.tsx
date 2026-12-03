import { t } from '@lingui/core/macro';
import { createFileRoute, linkOptions, notFound } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ComplianceAssessmentPage } from '../../../../../../features/compliance-assessments';
import { readByAddress, trpcClient, useTRPC } from '../../../../../../lib';
import { EntityUnavailable } from '../../../../../../components/layout';

const ComplianceAssessmentNotFound = () => (
  <EntityUnavailable
    title={t`Assessment unavailable`}
    description={t`This assessment has been deleted or is no longer accessible.`}
    listLabel={t`See all assessments`}
    listLink={linkOptions({ from: '/$tenantId/{-$organizationId}/compliance/assessments/$assessmentId', to: '..' })}
  />
);

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/compliance/assessments/$assessmentId')({
  loader: async ({ params }) => {
    const assessment = await readByAddress(trpcClient.complianceAssessments.getAssessment.query({ id: params.assessmentId }));
    if (!assessment) {
      throw notFound();
    }
    return { assessment, crumb: assessment.name };
  },
  notFoundComponent: ComplianceAssessmentNotFound,
  component: function ComplianceAssessmentRoute() {
    const trpc = useTRPC();
    const { assessment: initialData } = Route.useLoaderData();
    // The loader only seeds the first paint: an answer saved on this page reaches it through the query.
    const { data: assessment } = useQuery(trpc.complianceAssessments.getAssessment.queryOptions(
      { id: initialData.id },
      { initialData },
    ));
    if (!assessment) {
      throw notFound();
    }
    return <ComplianceAssessmentPage assessment={assessment} />;
  },
});
