import type { FunctionComponent } from 'react';
import { TooltipHint } from '../shared/tooltip-hint';
import { cn } from '../../utils';

/** A table cell's text on one line, cut with an ellipsis and shown whole in a tooltip. Needs a `TooltipHintProvider` above the table. */
export const CutText: FunctionComponent<{ value: string, className?: string }> = ({ value, className }) => (
  <TooltipHint hint={value}>
    <span className={cn('block min-w-0 truncate', className)}>{value}</span>
  </TooltipHint>
);
