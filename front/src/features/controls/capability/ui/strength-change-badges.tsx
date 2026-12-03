import type { StrengthRung } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { Text } from '@filigran/design-system';
import { StrengthBadge } from './strength-badge';

interface StrengthChangeBadgesProps {
  oldValue: StrengthRung | null,
  newValue: StrengthRung | null,
}

export const StrengthChangeBadges: FunctionComponent<StrengthChangeBadgesProps> = ({ oldValue, newValue }) => (
  <div className="flex items-center gap-x-2">
    <StrengthBadge value={oldValue ?? 'L0'} />
    <Text as="span" variant="content-compact" className="text-default-secondary">→</Text>
    <StrengthBadge value={newValue ?? 'L0'} />
  </div>
);
