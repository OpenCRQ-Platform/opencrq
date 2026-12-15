import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { PrimaryAssetPage } from '../../../../../../features/primary-assets/components/primary-asset-page';
import { useTRPC } from '../../../../../../lib';
import { Route as PrimaryAssetRoute } from '../$primaryAssetId';

const PrimaryAssetDetailPage = () => {
  const trpc = useTRPC();
  const { primaryAsset: initialData } = PrimaryAssetRoute.useLoaderData();
  const { data: primaryAsset } = useQuery(trpc.primaryAssets.getPrimaryAsset.queryOptions(
    { id: initialData.id },
    { initialData },
  ));
  if (!primaryAsset) {
    return null;
  }
  return <PrimaryAssetPage primaryAsset={primaryAsset} />;
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId/')({
  component: PrimaryAssetDetailPage,
});
