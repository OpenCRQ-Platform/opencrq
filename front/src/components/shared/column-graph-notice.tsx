import { Button, Paper, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { ReactElement, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import type { ColumnGraphEmptyKind } from './column-graph-notice-utils';
import { NOTICE_DELAY_MS } from './column-graph-notice-utils';

/** A graph that could not be read: the surface says what failed in its own words. */
export interface ColumnGraphFailure {
  title: string,
  description: string,
  /** Left out where the query cannot be asked again. */
  onRetry?: () => void,
}

/** What a graph says over its canvas when it has nothing to draw, or while its data is read again. */
export interface ColumnGraphStatus {
  /**
   * What the canvas says, with the surface's action, over a drawing that holds nothing. The graph
   * itself says the filtered and the hidden cases, since it owns the filters' clear and the hidden set.
   */
  emptyState?: ReactNode,
  /** The data could not be read: the frame stays, and the canvas says so instead of an empty drawing. */
  failure?: ColumnGraphFailure,
  /** The data under the drawing is being read again: a thin bar runs along the toolbar, the drawing stays. */
  refreshing?: boolean,
}

export type ColumnGraphNoticeKind = ColumnGraphEmptyKind | 'error';

interface ColumnGraphNoticeProps {
  kind: ColumnGraphNoticeKind,
  /** What the surface says, and offers, when it has nothing to draw. */
  emptyContent?: ReactNode,
  failure?: ColumnGraphFailure,
  onClearFilters?: () => void,
  onShowHidden: () => void,
}

const stopPropagation = (event: { stopPropagation: () => void }): void => event.stopPropagation();

/**
 * Says over the canvas why nothing is drawn and offers the way out. An empty drawing waits
 * `NOTICE_DELAY_MS` first, so a graph still laying out does not flash it; a failure shows at once.
 * Mounted while the kind holds, so a new kind waits again.
 */
export const ColumnGraphNotice = ({ kind, emptyContent, failure, onClearFilters, onShowHidden }: ColumnGraphNoticeProps): ReactElement | null => {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setElapsed(true), NOTICE_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  if (kind !== 'error' && !elapsed) {
    return null;
  }

  const body = (title: string, description: ReactNode, action?: ReactNode): ReactElement => (
    <>
      <Text variant="title-sm" as="div">{title}</Text>
      <Text variant="content-compact" as="div" className="text-default-secondary">{description}</Text>
      {action}
    </>
  );
  const content = (() => {
    switch (kind) {
      case 'error':
        return body(
          failure?.title ?? t`The graph could not be loaded`,
          failure?.description ?? t`An error occurred while reading it. Please try again.`,
          failure?.onRetry === undefined ? undefined : <Button priority="primary" size="sm" onClick={failure.onRetry}>{t`Try again`}</Button>,
        );
      case 'filtered':
        return body(
          t`No node matches these filters`,
          t`The filters of the toolbar leave nothing to draw.`,
          onClearFilters === undefined ? undefined : <Button priority="primary" size="sm" onClick={onClearFilters}>{t`Clear the filters`}</Button>,
        );
      case 'hidden':
        return body(
          t`Every node is hidden`,
          t`Hidden nodes are still part of the graph.`,
          <Button priority="primary" size="sm" onClick={onShowHidden}>{t`Show the hidden nodes`}</Button>,
        );
      case 'empty':
        return (
          <>
            <Text variant="title-sm" as="div">{t`Nothing to draw yet`}</Text>
            {emptyContent}
          </>
        );
    }
  })();

  return (
    <div data-column-graph-notice="" className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center p-4">
      <Paper
        elevation={1}
        padding={24}
        role={kind === 'error' ? 'alert' : 'status'}
        className="pointer-events-auto flex max-w-[440px] flex-col items-center gap-2 text-center"
        onClick={stopPropagation}
        onDoubleClick={stopPropagation}
        onContextMenu={stopPropagation}
        onPointerMove={stopPropagation}
      >
        {content}
      </Paper>
    </div>
  );
};
