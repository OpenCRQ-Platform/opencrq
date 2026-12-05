import { Chip } from '@filigran/design-system';
import type { StrengthRung } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { strengthLabel } from './strength-label';

const STRENGTH_SEVERITY: Record<StrengthRung, 'neutral' | 'critical' | 'high' | 'low'> = {
  L0: 'neutral',
  L1: 'critical',
  L2: 'high',
  L3: 'low',
};

interface StrengthBadgeProps {
  value: StrengthRung,
  /** Names the rung by the control's own rung names when it has them. */
  controlExternalId?: string | null,
}

export const StrengthBadge: FunctionComponent<StrengthBadgeProps> = ({ value, controlExternalId }) => (
  <Chip severity={STRENGTH_SEVERITY[value]} label={strengthLabel(value, controlExternalId)} />
);
