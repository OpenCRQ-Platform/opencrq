import { Button, Text } from '@filigran/design-system';
import type { FunctionComponent } from 'react';
import { Trans } from '@lingui/react/macro';
import { useOpenScopeDrawer } from '../use-open-scope-drawer';

interface NoMappedAssetBannerProps {
  organizationId: string,
}

export const NoMappedAssetBanner: FunctionComponent<NoMappedAssetBannerProps> = ({ organizationId }) => {
  const openScopeDrawer = useOpenScopeDrawer();

  return (
    <div className="flex items-center justify-between gap-4 rounded-l-sm border-l-2 border-l-feedback-warning-primary bg-[var(--bg-elevation-default-layer-1)] p-4">
      <Text as="p" variant="content-compact">
        <Trans>This scope maps no asset and declares no estate: nothing is measured over it until an asset is mapped or its estate is declared.</Trans>
      </Text>
      <div className="flex shrink-0 gap-2">
        <Button priority="secondary" onClick={() => openScopeDrawer(organizationId, 'manage-assets')}><Trans>Manage assets</Trans></Button>
        <Button priority="secondary" onClick={() => openScopeDrawer(organizationId, 'declare-estate')}><Trans>Declare the estate</Trans></Button>
      </div>
    </div>
  );
};
