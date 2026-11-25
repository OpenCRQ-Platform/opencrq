import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/requirements/$requirementId/')({
  loader: () => {
    throw redirect({
      from: '/$tenantId/{-$organizationId}/requirements/$requirementId',
      to: 'overview',
    });
  },
});
