import { Chip, Icon } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';

interface HomeDashboardChipsProps {
  isMyHome: boolean,
  isTenantHome: boolean,
}

export const HomeDashboardChips: FunctionComponent<HomeDashboardChipsProps> = ({ isMyHome, isTenantHome }) => (
  <span className="flex items-center gap-1.5">
    {isMyHome && <Chip severity="info" startIcon={<Icon name="house" size={16} />} label={t`My home`} />}
    {isTenantHome && <Chip label={t`Tenant home`} />}
  </span>
);
