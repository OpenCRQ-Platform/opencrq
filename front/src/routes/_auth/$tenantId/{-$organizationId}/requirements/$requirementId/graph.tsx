import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/requirements/$requirementId/graph')({
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/$tenantId/{-$organizationId}/requirements/$requirementId', params, replace: true });
  },
});
