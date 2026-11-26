import { createFileRoute, stripSearchParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PrimaryAssetPage } from '../../../../../../features/primary-assets/components/primary-asset-page';
import { PrimaryAssetUpdateSheet } from '../../../../../../features/primary-assets/components/primary-asset-update-sheet';
import {
  PRIMARY_ASSET_PAGE_LIST_SEARCH_DEFAULTS,
  primaryAssetPageListSearchSchema,
} from '../../../../../../features/primary-assets/primary-asset-page-list-search';
import { useTRPC } from '../../../../../../lib';
import { Route as PrimaryAssetRoute } from '../$primaryAssetId';

const PrimaryAssetDetailPage = () => {
  const trpc = useTRPC();
  const { primaryAsset: initialData } = PrimaryAssetRoute.useLoaderData();
  const [showUpdateSheet, setShowUpdateSheet] = useState(false);
  const { data: primaryAsset } = useQuery(trpc.primaryAssets.getPrimaryAsset.queryOptions(
    { id: initialData.id },
    { initialData },
  ));
  if (!primaryAsset) {
    return null;
  }
  return (
    <>
      <PrimaryAssetPage primaryAsset={primaryAsset} onEdit={() => setShowUpdateSheet(true)} />
      {showUpdateSheet && (
        <PrimaryAssetUpdateSheet primaryAssetId={primaryAsset.id} open={showUpdateSheet} onClose={() => setShowUpdateSheet(false)} />
      )}
    </>
  );
};

export const Route = createFileRoute('/_auth/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId/')({
  validateSearch: primaryAssetPageListSearchSchema,
  search: { middlewares: [stripSearchParams(PRIMARY_ASSET_PAGE_LIST_SEARCH_DEFAULTS)] },
  component: PrimaryAssetDetailPage,
});
