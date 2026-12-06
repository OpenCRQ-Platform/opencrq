import type { FunctionComponent, ReactNode } from 'react';
import { TooltipHint } from './tooltip-hint';

interface CutTextProps {
  /** The whole text, shown in the shared tooltip when the cell cuts it. */
  value: string,
  /** What is drawn, when it is not the plain text (a link's label). Defaults to `value`. */
  children?: ReactNode,
  className?: string,
}

/**
 * A one-line value cut with an ellipsis when wider than its column, shown whole in the shared
 * tooltip (Design standards s.3: a cell holds one line, a cut value is never clipped mid-word).
 * Needs a `TooltipHintProvider` above it, one per table.
 */
export const CutText: FunctionComponent<CutTextProps> = ({ value, children, className }) => (
  <TooltipHint hint={value}>
    <span className={`block min-w-0 truncate ${className ?? ''}`}>{children ?? value}</span>
  </TooltipHint>
);
