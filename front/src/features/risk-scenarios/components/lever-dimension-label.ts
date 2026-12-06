import type { CrqControlWhatIfDimension } from '@app/module/client';
import { t } from '@lingui/core/macro';
import type { NamedRungs } from '../../controls/capability/utils/named-rungs-utils';

/** A layer's strength rungs are levels of its own, so its strength move reads as a level. */
export const leverDimensionLabel = (dimension: CrqControlWhatIfDimension, named?: NamedRungs | null): string => {
  switch (dimension) {
    case 'strength': return named == null ? t`Strength` : t`Level`;
    case 'coverage': return t`Coverage`;
    case 'deploy': return t`Deployment`;
  }
};
