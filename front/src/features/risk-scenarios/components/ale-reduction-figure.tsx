import { t } from '@lingui/core/macro';
import type { FunctionComponent, ReactNode } from 'react';
import { Text } from '@filigran/design-system';
import { TooltipHint } from '../../../components/shared/tooltip-hint';
import { formatDollar, formatFractionAsPercent } from '../../../utils';
import { aleShare } from '../cve-gain-utils';

interface AleReductionFigureProps {
  mean: number,
  p10: number | null,
  p90: number | null,
  baselineAle: number | null,
  /**
   * Draws the figure on one line, its p10 to p90 band and `hintExtra` in the figure's tooltip, for a
   * table cell whose second line is taken by a caption (Design standards s.3: two lines at most).
   * Needs a `TooltipHintProvider` above it.
   */
  oneLine?: boolean,
  /** More context for the tooltip of a one-line figure (a staleness note, a computation date). */
  hintExtra?: ReactNode,
}

export const AleReductionFigure: FunctionComponent<AleReductionFigureProps> = ({ mean, p10, p90, baselineAle, oneLine, hintExtra }) => {
  const share = aleShare(mean, baselineAle);
  const low = p10 === null ? null : formatDollar(p10);
  const high = p90 === null ? null : formatDollar(p90);
  const spread = low !== null && high !== null ? t`p10 ${low} to p90 ${high}` : t`Band not computed`;
  const figure = (
    <span className="text-feedback-success-primary">
      -{formatDollar(mean)}{share !== null && ` (${formatFractionAsPercent(share, 1)})`}
    </span>
  );
  if (oneLine === true) {
    return (
      <TooltipHint hint={<span className="flex flex-col gap-1"><span>{spread}</span>{hintExtra}</span>}>
        {figure}
      </TooltipHint>
    );
  }
  return (
    <div className="flex flex-col">
      {figure}
      <Text variant="content-caption" className="text-default-secondary">{spread}</Text>
    </div>
  );
};
