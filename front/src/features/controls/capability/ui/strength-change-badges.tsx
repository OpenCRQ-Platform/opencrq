import type { StrengthRung } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { Text } from '@filigran/design-system';
import { StrengthBadge } from './strength-badge';

interface StrengthChangeBadgesProps {
  oldValue: StrengthRung | null,
  newValue: StrengthRung | null,
  controlExternalId?: string | null,
}

export const StrengthChangeBadges: FunctionComponent<StrengthChangeBadgesProps> = ({ oldValue, newValue, controlExternalId }) => (
  <div className="flex items-center gap-x-2">
    <StrengthBadge value={oldValue ?? 'L0'} controlExternalId={controlExternalId} />
    <Text as="span" variant="content-compact" className="text-default-secondary">→</Text>
    <StrengthBadge value={newValue ?? 'L0'} controlExternalId={controlExternalId} />
  </div>
);
