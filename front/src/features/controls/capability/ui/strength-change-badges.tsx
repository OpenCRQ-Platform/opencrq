import type { StrengthRung } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { Text } from '@filigran/design-system';
import type { NamedRungs } from '../utils/named-rungs-utils';
import { StrengthBadge } from './strength-badge';

interface StrengthChangeBadgesProps {
  oldValue: StrengthRung | null,
  newValue: StrengthRung | null,
  named?: NamedRungs | null,
}

export const StrengthChangeBadges: FunctionComponent<StrengthChangeBadgesProps> = ({ oldValue, newValue, named }) => (
  <div className="flex items-center gap-x-2">
    <StrengthBadge value={oldValue ?? 'L0'} named={named} />
    <Text as="span" variant="content-compact" className="text-default-secondary">→</Text>
    <StrengthBadge value={newValue ?? 'L0'} named={named} />
  </div>
);
