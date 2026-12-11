import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useState } from 'react';
import type { ProtectingControl } from '../../supporting-assets/protected-by-utils';
import { useTRPC } from '../../../lib';

interface AssetControlDrawer {
  /** The controls the asset's Protected by tab lists, the only ones a drawer can open on. */
  listedIds: ReadonlySet<string>,
  open: (capabilityId: string) => void,
  drawer: {
    control: ProtectingControl | null,
    supportingAssetId: string,
    scopeSelected: boolean,
    onClose: () => void,
  },
}

/** The asset's Protected by drawer, opened from another tab on the control it names. */
export const useAssetControlDrawer = (supportingAssetId: string): AssetControlDrawer => {
  const trpc = useTRPC();
  const { organizationId } = useParams({ strict: false });
  const [openId, setOpenId] = useState<string | null>(null);
  const { data } = useQuery(trpc.supportingAssets.getProtectingControls.queryOptions({
    supportingAssetId,
    organizationId: organizationId ?? null,
  }));
  const controls = data?.controls ?? [];
  return {
    listedIds: new Set(controls.map((control) => control.capabilityId)),
    open: setOpenId,
    drawer: {
      control: controls.find((control) => control.capabilityId === openId) ?? null,
      supportingAssetId,
      scopeSelected: organizationId !== undefined,
      onClose: () => setOpenId(null),
    },
  };
};
