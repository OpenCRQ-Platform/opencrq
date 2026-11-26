import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useTRPC } from '../../../lib';
import { useOptionalTenant } from '../../../providers/tenant-provider';

export const PRIMARY_ASSET_DEPENDENCY_LAYOUT = 'primary-asset-dependency-layout';
export const SUPPORTING_ASSET_DEPENDENCY_LAYOUT = 'supporting-asset-dependency-layout';

export type AssetPageKind = 'primary' | 'supporting';

interface AssetPages {
  openAsset: (kind: AssetPageKind, id: string) => void,
  openAssetInNewTab: (kind: AssetPageKind, id: string) => void,
  openRequirement: (organizationId: string, requirementId: string) => void,
  openRequirementInNewTab: (organizationId: string, requirementId: string) => void,
  /** The asset's Dependencies tab, its address naming the asset as failing. */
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
  const router = useRouter();
  const tenantId = useOptionalTenant()?.tenantId ?? '';

  const inNewTab = (href: string): void => {
    window.open(href, '_blank', 'noopener,noreferrer');
  };

  const openInNewTab = async (kind: AssetPageKind, id: string): Promise<void> => {
    if (kind === 'supporting') {
      inNewTab(router.buildLocation({ to: '/$tenantId/{-$organizationId}/assets/$supportingAssetId', params: { tenantId, supportingAssetId: id } }).href);
      return;
    }
    const asset = await queryClient.query(trpc.primaryAssets.getPrimaryAsset.queryOptions({ id }));
    if (asset !== null && asset !== undefined) {
      inNewTab(router.buildLocation({ to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId', params: { tenantId, organizationId: asset.organizationId, primaryAssetId: id } }).href);
    }
  };

  const requirementLocation = (organizationId: string, requirementId: string) => ({
    to: '/$tenantId/{-$organizationId}/requirements/$requirementId',
    params: { tenantId, organizationId, requirementId },
  } as const);

  const open = async (kind: AssetPageKind, id: string, dependencies: boolean): Promise<void> => {
    if (kind === 'supporting') {
      await navigate(dependencies
        ? { to: '/$tenantId/{-$organizationId}/assets/$supportingAssetId/dependencies', params: { tenantId, supportingAssetId: id }, search: { failing: [id] } }
        : { to: '/$tenantId/{-$organizationId}/assets/$supportingAssetId', params: { tenantId, supportingAssetId: id } });
      return;
    }
    const asset = await queryClient.query(trpc.primaryAssets.getPrimaryAsset.queryOptions({ id }));
    if (asset === null || asset === undefined) {
      return;
    }
    const params = { tenantId, organizationId: asset.organizationId, primaryAssetId: id };
    await navigate(dependencies
      ? { to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId/dependencies', params, search: { failing: [id] } }
      : { to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId', params });
  };

  return {
    openAsset: (kind, id) => {
      void open(kind, id, false);
    },
    openAssetInNewTab: (kind, id) => {
      void openInNewTab(kind, id);
    },
    openRequirement: (organizationId, requirementId) => {
      void navigate(requirementLocation(organizationId, requirementId));
    },
    openRequirementInNewTab: (organizationId, requirementId) => {
      inNewTab(router.buildLocation(requirementLocation(organizationId, requirementId)).href);
    },
    showBlastRadius: (kind, id) => {
      void open(kind, id, true);
    },
  };
};
