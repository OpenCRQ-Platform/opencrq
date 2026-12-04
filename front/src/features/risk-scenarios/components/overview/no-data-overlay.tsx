import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import { Text } from '@filigran/design-system';

export const NoDataOverlay: FunctionComponent = () => (
  <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-[var(--bg-elevation-default-layer-1)]/60 backdrop-blur-[4px]">
    <Text as="span" variant="content-compact-medium" className="text-default-secondary select-none"><Trans>Insufficient data</Trans></Text>
  </div>
);
