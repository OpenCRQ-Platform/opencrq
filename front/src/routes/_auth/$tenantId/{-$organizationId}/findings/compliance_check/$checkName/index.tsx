import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/compliance_check/$checkName/')({
  loader: () => {
    throw redirect({ from: '/$tenantId/{-$organizationId}/findings/compliance_check/$checkName', to: 'overview', search: true });
  },
});
