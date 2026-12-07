import { Button, Text } from '@filigran/design-system';
import type { FunctionComponent } from 'react';
import { Trans } from '@lingui/react/macro';
import { Notice } from '../../../components/shared';
import { useOpenScopeDrawer } from '../use-open-scope-drawer';

interface NoMappedAssetBannerProps {
  organizationId: string,
}

export const NoMappedAssetBanner: FunctionComponent<NoMappedAssetBannerProps> = ({ organizationId }) => {
  const openScopeDrawer = useOpenScopeDrawer();

  return (
    <Notice
      tone="warning"
      action={(
        <>
          <Button priority="secondary" onClick={() => openScopeDrawer(organizationId, 'manage-assets')}><Trans>Manage assets</Trans></Button>
          <Button priority="secondary" onClick={() => openScopeDrawer(organizationId, 'declare-estate')}><Trans>Declare the estate</Trans></Button>
        </>
      )}
    >
      <Text as="p" variant="content-compact">
        <Trans>This scope maps no asset and declares no estate: nothing is measured over it until an asset is mapped or its estate is declared.</Trans>
      </Text>
    </Notice>
  );
};
