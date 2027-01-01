import type { FunctionComponent } from 'react';
import { cn } from '../../utils/cn';
import { formatCompactCount } from '../../utils/format-currency';
import { formatNumber } from '../../utils/format-number';
import { formatSignedPoints } from './lifeline-utils';
import { TooltipHint, TooltipHintProvider } from './tooltip-hint';

/** From this value on a count is drawn compact ("1.4K") and its exact value is given on hover and focus. */
const COMPACT_FROM = 1_000;

/**
 * A count, compact from {@link COMPACT_FROM}, with the exact figure in the design system's tooltip. Below it
 * the count is exact already and gets no tooltip. It takes focus, so never place it inside a link or a button.
 * `signed` draws a change between two counts, its sign on both figures.
 */
export const CompactCount: FunctionComponent<{ value: number, signed?: boolean, className?: string }> = ({ value, signed, className }) => {
  const classes = cn('tabular-nums', className);
  const isSigned = signed === true;
  const exact = isSigned ? formatSignedPoints(value, formatNumber) : formatNumber(value);
  if (Math.abs(value) < COMPACT_FROM) {
    return <span className={classes}>{exact}</span>;
  }
  const compact = isSigned ? formatSignedPoints(value, formatCompactCount) : formatCompactCount(value);
  return (
    <TooltipHintProvider>
      <TooltipHint hint={exact}>
        <span tabIndex={0} className={cn(classes, 'cursor-default rounded-sm focus-visible:outline-none focus-visible:ring-2 ring-focus')}>{compact}</span>
      </TooltipHint>
    </TooltipHintProvider>
  );
};
