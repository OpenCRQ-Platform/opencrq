import type { FunctionComponent } from 'react';
import { Chip, Icon } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { CoverageBucket, CrqControlWhatIfDimension, StrengthRung } from '@app/module/client';
import type { NamedRungs } from '../../controls/capability/utils/named-rungs-utils';
import { StrengthBadge } from '../../controls/capability/ui/strength-badge';
import { CoverageBadge } from '../../controls/capability/ui/coverage-badge';

interface ControlEvolutionBadgesProps {
  dimension: CrqControlWhatIfDimension,
  currentStrength: StrengthRung,
  upgradedStrength: StrengthRung,
  currentCoverage: CoverageBucket,
  upgradedCoverage: CoverageBucket,
  /** A layer's own level names, which name its strength rungs. */
  named?: NamedRungs | null,
}

/**
 * Renders a single isolated what-if suggestion:
 * - `strength` / `coverage`: the one axis it steps, as `current -> upgraded`;
 * - `deploy`: the undeployed anchor state (`Not deployed`) stepped to the target state, where no
 *   single axis alone yields any gain, so the row never reads as two independent axis changes.
 */
export const ControlEvolutionBadges: FunctionComponent<ControlEvolutionBadgesProps> = ({
  dimension,
  currentStrength,
  upgradedStrength,
  currentCoverage,
  upgradedCoverage,
  named,
}) => {
  if (dimension === 'deploy') {
    return (
      <div className="flex items-center gap-x-2">
        <Chip label={t`Not deployed`} />
        <Icon name="arrow-right" size={16} className="text-default-secondary" />
        <StrengthBadge value={upgradedStrength} named={named} />
        <CoverageBadge value={upgradedCoverage} />
      </div>
    );
  }

  if (dimension === 'coverage') {
    return (
      <div className="flex items-center gap-x-2">
        <CoverageBadge value={currentCoverage} />
        <Icon name="arrow-right" size={16} className="text-default-secondary" />
        <CoverageBadge value={upgradedCoverage} />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-x-2">
      <StrengthBadge value={currentStrength} named={named} />
      <Icon name="arrow-right" size={16} className="text-default-secondary" />
      <StrengthBadge value={upgradedStrength} named={named} />
    </div>
  );
};
