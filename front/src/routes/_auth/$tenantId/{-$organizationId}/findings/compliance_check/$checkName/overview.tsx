import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { checkRefInput } from '../../../../../../../features/finding-detail/check-ref';
import { UniqueMisconfigurationOverview } from '../../../../../../../features/unique-misconfiguration-finding';
import { useTRPC } from '../../../../../../../lib';
import { Route as UniqueComplianceCheckRoute } from './route';

const UniqueComplianceCheckOverviewTab = () => {
  const trpc = useTRPC();
  const { tenantId, organizationId } = Route.useParams();
  const { finding: initialData, checkRef } = UniqueComplianceCheckRoute.useLoaderData();
  const { data } = useQuery(trpc.findingScore.getUniqueMisconfigurationFinding.queryOptions(
    { ...checkRefInput(checkRef), organizationId: organizationId ?? null },
    { initialData },
  ));
  const finding = data ?? initialData;
  return <UniqueMisconfigurationOverview tenantId={tenantId} organizationId={organizationId ?? null} finding={finding} checkRef={checkRef} name={finding.name ?? checkRef.checkName} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/compliance_check/$checkName/overview')({
  loader: () => ({ crumb: t`Overview` }),
  component: UniqueComplianceCheckOverviewTab,
});
