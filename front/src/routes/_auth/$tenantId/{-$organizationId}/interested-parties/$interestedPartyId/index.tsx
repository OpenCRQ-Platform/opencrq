import { createFileRoute, stripSearchParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { InterestedPartyDrawer } from '../../../../../../features/interested-parties/components/interested-party-drawer';
import { InterestedPartyPage } from '../../../../../../features/interested-parties/components/interested-party-page';
import {
  INTERESTED_PARTY_PAGE_LIST_SEARCH_DEFAULTS,
  interestedPartyPageListSearchSchema,
} from '../../../../../../features/interested-parties/interested-party-page-list-search';
import { useTRPC } from '../../../../../../lib';
import { Route as InterestedPartyRoute } from '../$interestedPartyId';

const InterestedPartyDetailPage = () => {
  const trpc = useTRPC();
  const { party: loaded } = InterestedPartyRoute.useLoaderData();
  const [isEditing, setIsEditing] = useState(false);
  const { data: parties } = useQuery(trpc.interestedParties.getInterestedParties.queryOptions({ organizationId: loaded.organizationId }));
  const party = parties === undefined ? loaded : parties.find((candidate) => candidate.id === loaded.id);
  if (party === undefined) {
    return null;
  }
  return (
    <>
      <InterestedPartyPage party={party} onEdit={() => setIsEditing(true)} />
      {isEditing && (
        <InterestedPartyDrawer organizationId={party.organizationId} interestedParty={party} open onClose={() => setIsEditing(false)} />
      )}
    </>
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/interested-parties/$interestedPartyId/')({
  validateSearch: interestedPartyPageListSearchSchema,
  search: { middlewares: [stripSearchParams(INTERESTED_PARTY_PAGE_LIST_SEARCH_DEFAULTS)] },
  component: InterestedPartyDetailPage,
});
