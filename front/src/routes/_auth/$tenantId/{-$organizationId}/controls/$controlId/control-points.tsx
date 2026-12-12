import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/controls/$controlId/control-points')({
  loader: () => {
    throw redirect({
      from: '/$tenantId/{-$organizationId}/controls/$controlId',
      to: 'findings',
      replace: true,
    });
  },
});
