import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/third-parties/$thirdPartyId/')({
  loader: () => {
    throw redirect({
      from: '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId',
      to: 'overview',
    });
  },
});
