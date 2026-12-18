import { createFileRoute, redirect } from '@tanstack/react-router';
import { attackSimulationHref } from '../../../../../features/unique-technique-finding/attack-simulation-address';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/technique/$')({
  beforeLoad: ({ location }) => {
    const href = attackSimulationHref(location);
    if (href !== null) {
      throw redirect({ href, replace: true });
    }
  },
});
