import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/suppliers/$supplierId/')({
  loader: () => {
    throw redirect({
      from: '/$tenantId/{-$organizationId}/suppliers/$supplierId',
      to: 'overview',
    });
  },
});
