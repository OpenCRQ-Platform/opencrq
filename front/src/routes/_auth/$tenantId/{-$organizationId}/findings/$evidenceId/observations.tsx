import { t } from '@lingui/core/macro';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { FindingObservationsTable } from '../../../../../../features/finding-detail';
import { findingObservationsListSearchSchema } from '../../../../../../features/finding-detail/finding-observations-list-search';
import { useUrlListFilters } from '../../../../../../hooks';
import { useTRPC } from '../../../../../../lib';

const FindingObservationsTab = () => {
  const trpc = useTRPC();
  const { evidenceId } = Route.useParams();
  const { filters, setFilters } = useUrlListFilters(findingObservationsListSearchSchema);
  const { data, isLoading } = useQuery(trpc.supportingAssets.listEvidenceObservations.queryOptions({ evidenceId }));
  const { data: connectorsStatus } = useQuery(trpc.integrations.getConnectorsStatus.queryOptions());
  return (
    <FindingObservationsTable
      data={data ?? undefined}
      isLoading={isLoading}
      openaevUrl={connectorsStatus?.openaev.url ?? null}
      chip={filters.filter ?? 'all'}
      onChipChange={(chip) => setFilters({ filter: chip === 'all' ? undefined : chip })}
    />
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/$evidenceId/observations')({
  validateSearch: findingObservationsListSearchSchema,
  loader: () => ({ crumb: t`Observations` }),
  component: FindingObservationsTab,
});
