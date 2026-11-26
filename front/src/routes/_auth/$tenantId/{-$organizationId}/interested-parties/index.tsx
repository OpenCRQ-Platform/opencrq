import { createFileRoute, stripSearchParams } from '@tanstack/react-router';
import { InterestedPartiesDataTable } from '../../../../../features';
import { INTERESTED_PARTIES_LIST_SEARCH_DEFAULTS, interestedPartiesListSearchSchema } from '../../../../../features/interested-parties/interested-parties-list-search';

const RouteComponent = () => {
  const { organizationId } = Route.useParams();
  return organizationId === undefined ? null : <InterestedPartiesDataTable organizationId={organizationId} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/interested-parties/')({
  validateSearch: interestedPartiesListSearchSchema,
  search: { middlewares: [stripSearchParams(INTERESTED_PARTIES_LIST_SEARCH_DEFAULTS)] },
  component: RouteComponent,
});
