import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/attack_simulation/$externalId/$expectationType/')({
  loader: () => {
    throw redirect({ from: '/$tenantId/{-$organizationId}/findings/attack_simulation/$externalId/$expectationType', to: 'overview' });
  },
});
