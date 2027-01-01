import type { FunctionComponent } from 'react';
import { cn } from '../../utils/cn';
import { formatCompactCount } from '../../utils/format-currency';
import { formatNumber } from '../../utils/format-number';
import { TooltipHint, TooltipHintProvider } from './tooltip-hint';

/** From this value on a count is drawn compact ("1.4K") and its exact value is given on hover and focus. */
const COMPACT_FROM = 1_000;

/**
 * A count, compact from {@link COMPACT_FROM}, with the exact figure in the design system's tooltip. Below it
 * the count is exact already and gets no tooltip. It takes focus, so never place it inside a link or a button.
 */
export const CompactCount: FunctionComponent<{ value: number, className?: string }> = ({ value, className }) => {
  const classes = cn('tabular-nums', className);
  if (Math.abs(value) < COMPACT_FROM) {
    return <span className={classes}>{formatNumber(value)}</span>;
  }
  return (
    <TooltipHintProvider>
      <TooltipHint hint={formatNumber(value)}>
        <span tabIndex={0} className={cn(classes, 'cursor-default rounded-sm focus-visible:outline-none focus-visible:ring-2 ring-focus')}>{formatCompactCount(value)}</span>
      </TooltipHint>
    </TooltipHintProvider>
  );
};
