import { Chip } from '@filigran/design-system';
import type { StrengthRung } from '@app/module/client';
import type { FunctionComponent } from 'react';
import type { NamedRungs } from '../utils/named-rungs-utils';
import { strengthLabel } from './strength-label';

const STRENGTH_SEVERITY: Record<StrengthRung, 'neutral' | 'critical' | 'high' | 'low'> = {
  L0: 'neutral',
  L1: 'critical',
  L2: 'high',
  L3: 'low',
};

interface StrengthBadgeProps {
  value: StrengthRung,
  /** A layer's own level names, which name the rung in place of the generic ones. */
  named?: NamedRungs | null,
}

export const StrengthBadge: FunctionComponent<StrengthBadgeProps> = ({ value, named }) => (
  <Chip severity={STRENGTH_SEVERITY[value]} label={strengthLabel(value, named)} />
);
