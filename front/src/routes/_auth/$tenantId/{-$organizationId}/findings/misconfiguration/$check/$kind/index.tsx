import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/misconfiguration/$check/$kind/')({
  loader: () => {
    throw redirect({ from: '/$tenantId/{-$organizationId}/findings/misconfiguration/$check/$kind', to: 'overview', search: true });
  },
});
