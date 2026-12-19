import { t } from '@lingui/core/macro';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { FindingObservationsTable } from '../../../../../../features/finding-detail';
import { findingObservationsListSearchSchema } from '../../../../../../features/finding-detail/finding-observations-list-search';
import { useUrlListFilters } from '../../../../../../hooks';
import { useTRPC } from '../../../../../../lib';
import { Route as FindingRoute } from '../$evidenceId';

const FindingObservationsTab = () => {
  const trpc = useTRPC();
  const { evidenceId } = Route.useParams();
  const { filters, setFilters } = useUrlListFilters(findingObservationsListSearchSchema);
  const { crumb } = FindingRoute.useLoaderData();
  const navigate = useNavigate({ from: Route.fullPath });
  const { data, isLoading } = useQuery(trpc.supportingAssets.listEvidenceObservations.queryOptions({ evidenceId }));
  return (
    <FindingObservationsTable
      data={data ?? undefined}
      isLoading={isLoading}
      chip={filters.filter ?? 'all'}
      onChipChange={(chip) => setFilters({ filter: chip === 'all' ? undefined : chip })}
      openObservationId={filters.observation}
      // Opening takes a history entry, so Back closes the drawer.
      onOpenObservation={(observation) => void navigate({ search: (previous) => ({ ...previous, observation }), replace: observation === undefined })}
      findingTitle={crumb}
    />
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/$evidenceId/observations')({
  validateSearch: findingObservationsListSearchSchema,
  loader: () => ({ crumb: t`Observations` }),
  component: FindingObservationsTab,
});
