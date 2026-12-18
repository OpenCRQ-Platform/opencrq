import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { UniqueMisconfigurationOverview } from '../../../../../../../../features/unique-misconfiguration-finding';
import { checkRefInput } from '../../../../../../../../features/finding-detail/check-ref';
import { useTRPC } from '../../../../../../../../lib';
import { Route as UniqueMisconfigurationFindingRoute } from './route';

const UniqueMisconfigurationFindingOverviewTab = () => {
  const trpc = useTRPC();
  const { tenantId, organizationId } = Route.useParams();
  const { finding: initialData, checkRef, name } = UniqueMisconfigurationFindingRoute.useLoaderData();
  const { data } = useQuery(trpc.findingScore.getUniqueMisconfigurationFinding.queryOptions(
    { ...checkRefInput(checkRef), organizationId: organizationId ?? null },
    { initialData },
  ));
  const finding = data ?? initialData;
  return <UniqueMisconfigurationOverview tenantId={tenantId} organizationId={organizationId ?? null} finding={finding} checkRef={checkRef} name={name} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind/overview')({
  loader: () => ({ crumb: t`Overview` }),
  component: UniqueMisconfigurationFindingOverviewTab,
});
