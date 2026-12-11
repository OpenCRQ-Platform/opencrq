import { skipToken, useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useState } from 'react';
import type { ProtectingControl } from '../../supporting-assets/protected-by-utils';
import { useTRPC } from '../../../lib';

interface AssetControlDrawer {
  open: (capabilityId: string) => void,
  drawer: {
    control: ProtectingControl | null,
    supportingAssetId: string,
    scopeSelected: boolean,
    onClose: () => void,
  },
}

/**
 * The asset's Protected by drawer, opened from another tab on any control. The tab's list, read
 * ahead, shows a control it holds at once; a control it leaves out waits for its own read.
 */
export const useAssetControlDrawer = (supportingAssetId: string): AssetControlDrawer => {
  const trpc = useTRPC();
  const { organizationId } = useParams({ strict: false });
  const [openId, setOpenId] = useState<string | null>(null);
  const scope = { supportingAssetId, organizationId: organizationId ?? null };
  const { data: listed } = useQuery(trpc.supportingAssets.getProtectingControls.queryOptions(scope));
  const { data } = useQuery(trpc.supportingAssets.getProtectingControl.queryOptions(
    openId === null ? skipToken : { ...scope, capabilityId: openId },
    { placeholderData: () => listed?.controls.find((control) => control.capabilityId === openId) },
  ));
  return {
    open: setOpenId,
    drawer: {
      control: openId === null ? null : data ?? null,
      supportingAssetId,
      scopeSelected: organizationId !== undefined,
      onClose: () => setOpenId(null),
    },
  };
};
