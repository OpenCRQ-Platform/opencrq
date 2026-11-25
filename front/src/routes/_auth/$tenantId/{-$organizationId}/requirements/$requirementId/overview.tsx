import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { RequirementOverview } from '../../../../../../features';
import { useTRPC } from '../../../../../../lib';
import { Route as RequirementRoute } from '../$requirementId';

const RequirementOverviewPage = () => {
  const trpc = useTRPC();
  const { requirement: initialData } = RequirementRoute.useLoaderData();
  const { data: requirement } = useQuery(trpc.requirements.getRequirement.queryOptions({ id: initialData.id }, { initialData }));
  return requirement ? <RequirementOverview requirement={requirement} /> : null;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/requirements/$requirementId/overview')({
  loader: () => ({ crumb: t`Overview` }),
  component: RequirementOverviewPage,
});
