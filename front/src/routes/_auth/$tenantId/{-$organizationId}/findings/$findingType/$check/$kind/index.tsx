import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind/')({
  loader: () => {
    throw redirect({ from: '/$tenantId/{-$organizationId}/findings/$findingType/$check/$kind', to: 'overview', search: true });
  },
});
