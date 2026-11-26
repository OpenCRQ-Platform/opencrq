import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { riskScopeHref } from '../../../../../features/organizations/scope-path-utils';
import { trpcClient } from '../../../../../lib';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/requirements/$requirementId')({
  loader: async ({ params, location }) => {
    const requirement = await trpcClient.requirements.getRequirement.query({ id: params.requirementId });
    if (!requirement) {
      throw redirect({
        to: '/$tenantId/{-$organizationId}/requirements',
        params: { tenantId: params.tenantId, organizationId: params.organizationId },
      });
    }
    if (params.organizationId !== undefined && requirement.organizationId !== params.organizationId) {
      throw redirect({ href: riskScopeHref(location, params.tenantId, params.organizationId, requirement.organizationId) });
    }
    return { requirement, crumb: requirement.name };
  },
  component: Outlet,
});
