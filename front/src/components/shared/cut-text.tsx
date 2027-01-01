import type { FunctionComponent, ReactNode } from 'react';
import { cn } from '../../utils/cn';
import { TooltipHint } from './tooltip-hint';

interface CutTextProps {
  /** The whole text, shown in the shared tooltip when the cell cuts it. */
  value: string,
  /** What is drawn, when it is not the plain text (a link's label). Defaults to `value`. */
  children?: ReactNode,
  className?: string,
  /** Opens the tooltip on focus too, for a text drawn shorter than `value` even when its column does not cut it. */
  focusable?: boolean,
}

/**
 * A one-line value cut with an ellipsis when wider than its column, shown whole in the shared
 * tooltip (Design standards s.3: a cell holds one line, a cut value is never clipped mid-word).
 * Needs a `TooltipHintProvider` above it, one per table.
 */
export const CutText: FunctionComponent<CutTextProps> = ({ value, children, className, focusable }) => (
  <TooltipHint hint={value}>
    <span
      tabIndex={focusable === true ? 0 : undefined}
      className={cn('block min-w-0 truncate', focusable === true && 'cursor-default rounded-sm focus-visible:outline-none focus-visible:ring-2 ring-focus', className)}
    >
      {children ?? value}
    </span>
  </TooltipHint>
);
