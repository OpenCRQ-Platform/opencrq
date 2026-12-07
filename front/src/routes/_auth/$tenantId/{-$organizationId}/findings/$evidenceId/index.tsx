import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/$evidenceId/')({
  // Every finding kind is tabbed, its Overview first, as the parent route renders it.
  loader: () => {
    throw redirect({ from: '/$tenantId/{-$organizationId}/findings/$evidenceId', to: 'overview' });
  },
});
