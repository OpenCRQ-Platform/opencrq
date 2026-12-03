import type { CoverageBucket } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { Text } from '@filigran/design-system';
import { CoverageBadge } from './coverage-badge';

interface CoverageChangeBadgesProps {
  oldValue: CoverageBucket | null,
  newValue: CoverageBucket | null,
}

export const CoverageChangeBadges: FunctionComponent<CoverageChangeBadgesProps> = ({ oldValue, newValue }) => (
  <div className="flex items-center gap-x-2">
    <CoverageBadge value={oldValue ?? 'L0'} />
    <Text as="span" variant="content-compact" className="text-default-secondary">→</Text>
    <CoverageBadge value={newValue ?? 'L0'} />
  </div>
);
