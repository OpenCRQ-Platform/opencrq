import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { UniqueMisconfigurationOverview } from '../../../../../../../../features/unique-misconfiguration-finding';
import { useTRPC } from '../../../../../../../../lib';
import { Route as UniqueMisconfigurationFindingRoute } from './route';

const UniqueMisconfigurationFindingOverviewTab = () => {
  const trpc = useTRPC();
  const { tenantId, organizationId } = Route.useParams();
  const { finding: initialData } = UniqueMisconfigurationFindingRoute.useLoaderData();
  const { data } = useQuery(trpc.findingScore.getUniqueMisconfigurationFinding.queryOptions(
    { check: initialData.check, kind: initialData.kind, detail: initialData.detail, organizationId: organizationId ?? null },
    { initialData },
  ));
  const finding = data ?? initialData;
  return <UniqueMisconfigurationOverview tenantId={tenantId} organizationId={organizationId ?? null} finding={finding} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind/overview')({
  loader: () => ({ crumb: t`Overview` }),
  component: UniqueMisconfigurationFindingOverviewTab,
});
