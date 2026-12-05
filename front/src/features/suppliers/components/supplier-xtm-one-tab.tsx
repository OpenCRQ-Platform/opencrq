import { Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import { SectionCard } from '../../../components/shared';

export const SupplierXtmOneTab: FunctionComponent = () => (
  <SectionCard title={t`CTEM cases on its endpoints`} titleVariant="inside">
    <Text variant="content-base" className="text-default-secondary">
      <Trans>The XTM One CTEM cases opened on this supplier's endpoints will show here.</Trans>
    </Text>
  </SectionCard>
);
