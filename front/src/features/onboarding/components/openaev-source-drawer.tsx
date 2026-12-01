import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { OPENAEV_DOCUMENTATION_URL, openaevEnvBlock } from '../onboarding-utils';
import { ScheduledSourceDrawer } from './scheduled-source-drawer';

interface OpenaevSourceDrawerProps {
  tenantId: string,
  open: boolean,
  onClose: () => void,
}

export const OpenaevSourceDrawer: FunctionComponent<OpenaevSourceDrawerProps> = ({ tenantId, open, onClose }) => (
  <ScheduledSourceDrawer
    source="openaev"
    unavailableMessage={t`A platform administrator enables OpenAEV for this tenant: set the variables below in the platform's environment, then restart the platform.`}
    envBlock={openaevEnvBlock(tenantId)}
    documentationUrl={OPENAEV_DOCUMENTATION_URL}
    open={open}
    onClose={onClose}
  />
);
