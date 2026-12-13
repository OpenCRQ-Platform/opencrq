import { t } from '@lingui/core/macro';
import { createFileRoute, stripSearchParams } from '@tanstack/react-router';
import { UniqueMisconfigurationAssets } from '../../../../../../../../features/unique-misconfiguration-finding';
import {
  UNIQUE_MISCONFIGURATION_ASSETS_LIST_SEARCH_DEFAULTS,
  uniqueMisconfigurationAssetsListSearchSchema,
} from '../../../../../../../../features/unique-misconfiguration-finding/unique-misconfiguration-finding-list-search';
import { useUrlListFilters } from '../../../../../../../../hooks';
import { Route as UniqueMisconfigurationFindingRoute } from './route';

const UniqueMisconfigurationFindingAssetsTab = () => {
  const { organizationId } = Route.useParams();
  const { finding } = UniqueMisconfigurationFindingRoute.useLoaderData();
  const { filters, setFilters } = useUrlListFilters(uniqueMisconfigurationAssetsListSearchSchema);
  return (
    <UniqueMisconfigurationAssets
      check={finding.check}
      kind={finding.kind}
      detail={finding.detail}
      organizationId={organizationId ?? null}
      state={filters.state}
      operatedBy={filters.operatedBy}
      protectedBy={filters.protectedBy}
      onFiltersChange={setFilters}
    />
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/findings/misconfiguration/$check/$kind/assets')({
  validateSearch: uniqueMisconfigurationAssetsListSearchSchema,
  search: { middlewares: [stripSearchParams(UNIQUE_MISCONFIGURATION_ASSETS_LIST_SEARCH_DEFAULTS)] },
  loader: () => ({ crumb: t`Assets` }),
  component: UniqueMisconfigurationFindingAssetsTab,
});
