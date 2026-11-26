import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { trpcClient } from '../../../../../lib';

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/interested-parties/$interestedPartyId')({
  loader: async ({ params }) => {
    const { tenantId, organizationId, interestedPartyId } = params;
    if (organizationId === undefined) {
      throw redirect({ to: '/$tenantId/{-$organizationId}', params: { tenantId } });
    }
    const parties = await trpcClient.interestedParties.getInterestedParties.query({ organizationId });
    const party = parties.find((candidate) => candidate.id === interestedPartyId);
    if (party === undefined) {
      throw redirect({ to: '/$tenantId/{-$organizationId}/interested-parties', params: { tenantId, organizationId } });
    }
    return { party, crumb: party.name };
  },
  component: Outlet,
});
