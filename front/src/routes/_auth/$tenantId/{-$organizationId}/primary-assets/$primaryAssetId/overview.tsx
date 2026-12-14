import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId/overview')({
  beforeLoad: ({ params, location }) => {
    throw redirect({ to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId', params, search: location.search, replace: true });
  },
});
