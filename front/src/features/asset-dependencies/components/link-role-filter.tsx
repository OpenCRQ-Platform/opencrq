import type { SupportToPrimaryLinkRole } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import { FilterPill, FilterPillItem } from '../../../components/ui/filter-pill';
import { getLinkRoleLabel } from '../link-role-labels';
import { ANY_LINK_ROLE } from '../link-roles-utils';

interface LinkRoleFilterProps {
  /** The roles the links on screen carry. */
  roles: ReadonlyArray<SupportToPrimaryLinkRole>,
  role: SupportToPrimaryLinkRole | typeof ANY_LINK_ROLE,
  onChange: (role: SupportToPrimaryLinkRole | typeof ANY_LINK_ROLE) => void,
}

export const LinkRoleFilter: FunctionComponent<LinkRoleFilterProps> = ({ roles, role, onChange }) => (
  <FilterPill label={t`Role`} valueLabel={role === ANY_LINK_ROLE ? undefined : getLinkRoleLabel(role)}>
    <FilterPillItem selected={role === ANY_LINK_ROLE} onSelect={() => onChange(ANY_LINK_ROLE)}>
      <Trans>All roles</Trans>
    </FilterPillItem>
    {roles.map((option) => (
      <FilterPillItem key={option} selected={role === option} onSelect={() => onChange(option)}>
        {getLinkRoleLabel(option)}
      </FilterPillItem>
    ))}
  </FilterPill>
);
