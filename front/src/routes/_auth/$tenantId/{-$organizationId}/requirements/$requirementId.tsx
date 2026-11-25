import { Button } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { createFileRoute, linkOptions, Outlet, redirect } from '@tanstack/react-router';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RequirementDrawer } from '../../../../../features';
import { riskScopeHref } from '../../../../../features/organizations/scope-path-utils';
import { DetailPageLayout, RouteTabs } from '../../../../../components/shared';
import { trpcClient, useTRPC } from '../../../../../lib';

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
  component: function RequirementLayout() {
    const trpc = useTRPC();
    const { requirement: initialData } = Route.useLoaderData();
    const [isEditing, setIsEditing] = useState(false);
    const { data: requirement } = useQuery(trpc.requirements.getRequirement.queryOptions({ id: initialData.id }, { initialData }));

    if (!requirement) {
      return null;
    }

    const tabs = [
      {
        key: 'overview',
        linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/requirements/$requirementId', to: 'overview' }),
        label: t`Overview`,
      },
      {
        key: 'graph',
        linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/requirements/$requirementId', to: 'graph' }),
        label: t`Graph`,
      },
    ];

    return (
      <>
        <DetailPageLayout
          title={requirement.name}
          actions={<Button onClick={() => setIsEditing(true)}><Trans>Edit</Trans></Button>}
        >
          <RouteTabs tabs={tabs} />
          <Outlet />
        </DetailPageLayout>
        {isEditing && (
          <RequirementDrawer organizationId={requirement.organizationId} requirement={requirement} open onClose={() => setIsEditing(false)} />
        )}
      </>
    );
  },
});
