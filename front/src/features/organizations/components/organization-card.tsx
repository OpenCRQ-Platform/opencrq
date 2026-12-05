import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { RevenueBand } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { Icon } from '@filigran/design-system';
import type { BadgeGroupItem } from '../../../components/ui';
import { IconActions, IconActionsItem } from '../../../components/shared/icon-actions';
import { formatCompactCount, formatRevenueBand } from '../../../utils';
import { EMPTY_VALUE } from '../../../utils/empty-value';
import { CurrentMark } from '../../../components/shared';
import { CountryFlag } from '../../../components/shared/country-flag';
import { EntityCard } from '../../../components/ui';
import { ScopePinButton } from './scope-pin-button';

export interface OrganizationCardProps {
  id: string,
  name: string,
  description: string | null,
  sector: { id: string, name: string } | null,
  countries: ReadonlyArray<{ id: string, name: string, isoAlpha2: string }>,
  employeeCount: number | null,
  revenueBand: RevenueBand | null,
  estate: string,
  onDelete: (id: string) => void,
  onNavigate: (id: string) => void,
  pinned: boolean,
  onPinnedChange: (pinned: boolean) => void,
  isCurrent?: boolean,
}

export const OrganizationCard: FunctionComponent<OrganizationCardProps> = ({
  id,
  name,
  description,
  sector,
  countries,
  employeeCount,
  revenueBand,
  estate,
  onDelete,
  onNavigate,
  pinned,
  onPinnedChange,
  isCurrent,
}) => {
  const badges: Array<BadgeGroupItem> = [{ title: estate }];
  if (sector) {
    badges.push({ title: sector.name });
  }
  for (const country of countries) {
    badges.push({ title: country.name, icon: <CountryFlag isoAlpha2={country.isoAlpha2} />, entity: 'location' });
  }
  return (
    <EntityCard
      title={name}
      description={description ?? EMPTY_VALUE}
      data={
        <>
          {formatCompactCount(employeeCount)}
          {' '}
          {t`employees`}
          {' · '}
          {formatRevenueBand(revenueBand)}
        </>
      }
      badges={badges}
      onClick={() => onNavigate(id)}
      selected={isCurrent}
      actions={(
        <div className="flex items-center gap-2">
          {isCurrent === true && <CurrentMark label={t`Current scope`} />}
          <ScopePinButton pinned={pinned} onToggle={onPinnedChange} />
          <IconActions icon={<Icon name="ellipsis-vertical" size={16} className="text-filigran-brand-primary" />}>
            <IconActionsItem
              onClick={(e) => {
                e.stopPropagation();
                onDelete(id);
              }}
            >
              <Trans>Delete</Trans>
            </IconActionsItem>
          </IconActions>
        </div>
      )}
    />
  )
};
