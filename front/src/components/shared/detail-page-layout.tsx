import type { FunctionComponent, ReactNode } from 'react';
import { Text } from '@filigran/design-system';
import { cn } from '../../utils/cn';
import { TooltipHint, TooltipHintProvider } from './tooltip-hint';

interface DetailPageLayoutProps {
  title: string,
  titleLeading?: ReactNode,
  /** Short meta (chips, a status) on the title row, after the title, so it costs no header row. */
  titleMeta?: ReactNode,
  /** What the reader needs to read the page's figures right, under the title. */
  subtitle?: ReactNode,
  actions?: ReactNode,
  /**
   * Bounds the page to the height its parent gives it, for content that scrolls inside itself (a
   * list under `ScrollAwayHeaderLayout`) rather than with the page.
   */
  fillHeight?: boolean,
  children: ReactNode,
}

export const DetailPageLayout: FunctionComponent<DetailPageLayoutProps> = ({ title, titleLeading, titleMeta, subtitle, actions, fillHeight, children }) => (
  <div className={cn('flex flex-col gap-6', fillHeight === true && 'min-h-0 flex-1')}>
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          {titleLeading}
          <TooltipHintProvider>
            <TooltipHint hint={title}>
              <div className="min-w-0 flex-1">
                <Text as="h1" variant="title-md" className="truncate">{title}</Text>
              </div>
            </TooltipHint>
          </TooltipHintProvider>
          {titleMeta && <div className="flex shrink-0 items-center gap-2">{titleMeta}</div>}
        </div>
        {actions && <div className="shrink-0">{actions}</div>}
      </div>
      {subtitle}
    </div>
    {children}
  </div>
);
