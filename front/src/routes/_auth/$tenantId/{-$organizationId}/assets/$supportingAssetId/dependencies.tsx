import { t } from '@lingui/core/macro';
import { createFileRoute, stripSearchParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { SupportingAssetDependenciesTab } from '../../../../../../features';
import {
  SUPPORTING_ASSET_DEPENDENCIES_LIST_SEARCH_DEFAULTS,
  supportingAssetDependenciesListSearchSchema,
} from '../../../../../../features/asset-dependencies/supporting-asset-dependencies-list-search';
import { useTRPC } from '../../../../../../lib';
import { assetNameText } from '../../../../../../utils/asset-name-utils';
import { Route as SupportingAssetRoute } from '../$supportingAssetId';

const SupportingAssetDependenciesPage = () => {
  const trpc = useTRPC();
  const { supportingAsset: initialData } = SupportingAssetRoute.useLoaderData();
  const { data: supportingAsset } = useQuery(trpc.supportingAssets.getSupportingAsset.queryOptions(
    { id: initialData.id },
    { initialData },
  ));

  return (
    <SupportingAssetDependenciesTab
      supportingAssetId={initialData.id}
      supportingAssetName={assetNameText(supportingAsset ?? initialData, t`Unnamed asset`)}
      categoryId={supportingAsset?.categoryId}
    />
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/assets/$supportingAssetId/dependencies')({
  validateSearch: supportingAssetDependenciesListSearchSchema,
  search: { middlewares: [stripSearchParams(SUPPORTING_ASSET_DEPENDENCIES_LIST_SEARCH_DEFAULTS)] },
  loader: () => ({ crumb: t`Business dependencies` }),
  component: SupportingAssetDependenciesPage,
});
