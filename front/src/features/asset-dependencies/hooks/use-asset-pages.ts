import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { persistView } from '../../../hooks/utils/use-persisted-view';
import { useTRPC } from '../../../lib';
import { useOptionalTenant } from '../../../providers/tenant-provider';

export const PRIMARY_ASSET_DEPENDENCY_LAYOUT = 'primary-asset-dependency-layout';
export const SUPPORTING_ASSET_DEPENDENCY_LAYOUT = 'supporting-asset-dependency-layout';

export type AssetPageKind = 'primary' | 'supporting';

interface AssetPages {
  openAsset: (kind: AssetPageKind, id: string) => void,
  /** The asset's Dependencies tab, switched to its blast radius. */
  showBlastRadius: (kind: AssetPageKind, id: string) => void,
}

/**
 * Opens an asset's pages from a graph. A primary asset's page lives under its risk scope, which a
 * graph drawn on a supporting asset's page does not carry, so the scope is read first.
 */
export const useAssetPages = (): AssetPages => {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const tenantId = useOptionalTenant()?.tenantId ?? '';

  const open = async (kind: AssetPageKind, id: string, dependencies: boolean): Promise<void> => {
    if (kind === 'supporting') {
      await navigate(dependencies
        ? { to: '/$tenantId/{-$organizationId}/assets/$supportingAssetId/dependencies', params: { tenantId, supportingAssetId: id } }
        : { to: '/$tenantId/{-$organizationId}/assets/$supportingAssetId', params: { tenantId, supportingAssetId: id } });
      return;
    }
    const asset = await queryClient.query(trpc.primaryAssets.getPrimaryAsset.queryOptions({ id }));
    if (asset === null || asset === undefined) {
      return;
    }
    const params = { tenantId, organizationId: asset.organizationId, primaryAssetId: id };
    await navigate(dependencies
      ? { to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId/dependencies', params }
      : { to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId', params });
  };

  return {
    openAsset: (kind, id) => {
      void open(kind, id, false);
    },
    showBlastRadius: (kind, id) => {
      persistView(kind === 'primary' ? PRIMARY_ASSET_DEPENDENCY_LAYOUT : SUPPORTING_ASSET_DEPENDENCY_LAYOUT, 'blast');
      void open(kind, id, true);
    },
  };
};
