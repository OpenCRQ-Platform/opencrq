import type { FunctionComponent, ReactNode } from 'react';
import { Spinner, Text } from '@filigran/design-system';
import { cn } from '../../utils';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../legacy-ui';

type NoticeTone = 'warning' | 'info';

const RULE: Record<NoticeTone, string> = {
  warning: 'border-l-feedback-warning-primary',
  info: 'border-l-filigran-brand-primary',
};

const TITLE: Record<NoticeTone, string> = {
  warning: 'text-feedback-warning-primary',
  info: 'text-filigran-brand-primary',
};

interface NoticeBase {
  tone: NoticeTone,
  role?: 'status',
  children: ReactNode,
}

interface PlainNotice extends NoticeBase {
  title?: ReactNode,
  /** Leading spinner, for a state that resolves on its own. */
  busy?: boolean,
  action?: ReactNode,
  collapsible?: false,
}

/** The title becomes the trigger and the body is open by default. */
interface CollapsibleNotice extends NoticeBase {
  title: ReactNode,
  collapsible: true,
  busy?: never,
  action?: never,
}

/**
 * The quiet in-page notice: a thin severity rule on the card surface, where FDS `Alert` is a
 * tinted block with no collapse and no busy glyph. A stopgap until the design system offers one,
 * see `LIBRARY-FEEDBACK.md`.
 */
export const Notice: FunctionComponent<PlainNotice | CollapsibleNotice> = ({ tone, title, busy, action, collapsible, role, children }) => (
  <div role={role} className={cn('rounded-l-sm border-l-2 bg-[var(--bg-elevation-default-layer-1)]', RULE[tone])}>
    {collapsible ? (
      <Accordion type="single" collapsible defaultValue="notice">
        <AccordionItem value="notice" className="border-none">
          <AccordionTrigger className="min-h-12 px-4 hover:no-underline!">
            <Text as="span" variant="title-sm" className={TITLE[tone]}>{title}</Text>
          </AccordionTrigger>
          <AccordionContent className="px-4 pt-2 pb-4">{children}</AccordionContent>
        </AccordionItem>
      </Accordion>
    ) : (
      <div className="flex items-center gap-2 px-4 py-3">
        {busy && <Spinner size="sm" />}
        <div className="min-w-0 flex-1">
          {title && <Text as="p" variant="title-sm" className={cn(TITLE[tone], 'mb-2')}>{title}</Text>}
          {children}
        </div>
        {action && <div className="ml-2 flex shrink-0 gap-2">{action}</div>}
      </div>
    )}
  </div>
);
