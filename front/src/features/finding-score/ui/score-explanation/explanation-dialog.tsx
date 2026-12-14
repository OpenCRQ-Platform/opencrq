import { Button, Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger, Icon } from '@filigran/design-system';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent, ReactNode } from 'react';
import { useState } from 'react';
import { cn } from '../../../../utils';

/**
 * The small "i" beside a score, and the modal it opens.
 *
 * It sits beside the name of what it explains, never beside the figure: the name says what is
 * about to be explained, and the corner of a panel is left to carry one thing, its score. A table
 * cell is the exception, where the column header names the figure and the "i" sits beside it.
 *
 * Each trigger owns its own dialog because there can be several on a page and nothing coordinates
 * them. Clicks on the "i" and in the dialog are swallowed so neither follows the link or the row
 * the "i" sits in, and `triggerLabel` must say which score it explains: a screen reader lists the
 * buttons of a page side by side.
 */
interface ExplanationDialogContent {
  title: string,
  /** What the explanation is about, under the title. */
  description?: string,
  /** Beside Close, for where the explanation leads next. */
  footerAction?: ReactNode,
  children: ReactNode,
}

/**
 * The explanation modal with no trigger of its own, for a surface that opens it from something
 * else than the "i", a matrix cell for one.
 */
export const ExplanationDialog: FunctionComponent<ExplanationDialogContent & {
  open: boolean,
  onOpenChange: (open: boolean) => void,
  trigger?: ReactNode,
}> = ({ open, onOpenChange, trigger, title, description, footerAction, children }) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    {trigger}
    <DialogContent onClick={(event) => event.stopPropagation()}>
      <DialogTitle>{title}</DialogTitle>
      {description !== undefined && <DialogDescription>{description}</DialogDescription>}
      <DialogBody className="flex flex-col gap-5 py-2">
        {children}
      </DialogBody>
      <DialogFooter>
        {footerAction}
        <DialogClose asChild>
          <Button priority="secondary"><Trans>Close</Trans></Button>
        </DialogClose>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);

export const ExplanationDialogButton: FunctionComponent<ExplanationDialogContent & {
  triggerLabel: string,
  className?: string,
}> = ({ triggerLabel, className, ...content }) => {
  const [open, setOpen] = useState(false);

  return (
    <ExplanationDialog
      {...content}
      open={open}
      onOpenChange={setOpen}
      trigger={(
        <DialogTrigger asChild>
          <button
            type="button"
            aria-label={triggerLabel}
            onClick={(event) => event.stopPropagation()}
            className={cn(
              'inline-flex size-[18px] shrink-0 cursor-help items-center justify-center rounded-full border border-transparent text-default-secondary transition-colors hover:border-[color:var(--border-elevation-subtle)] hover:text-[color:var(--color-filigran-brand-primary)]',
              className,
            )}
          >
            <Icon name="info" size={16} />
          </button>
        </DialogTrigger>
      )}
    />
  );
};
