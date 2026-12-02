import { Dialog, DialogBody, DialogContent, DialogDescription, DialogTitle } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { ReactElement, ReactNode } from 'react';
import type { GraphShortcut } from './column-graph-keyboard';
import { shortcutKeys, shortcutText, wheelZoomKeys } from './column-graph-keyboard';
import { TooltipHint } from './tooltip-hint';

/** What each shortcut does, in the order the dialog lists them. */
export const shortcutLabels = (): Array<{ shortcut: GraphShortcut, label: string }> => [
  { shortcut: 'undo', label: t`Undo the last change of the view` },
  { shortcut: 'redo', label: t`Redo the change last undone` },
  { shortcut: 'fit', label: t`Fit the whole graph` },
  { shortcut: 'fitSelection', label: t`Fit the selection` },
  { shortcut: 'zoomIn', label: t`Zoom in` },
  { shortcut: 'zoomOut', label: t`Zoom out` },
  { shortcut: 'locate', label: t`Locate the selection` },
  { shortcut: 'focus', label: t`Bring the selection to the centre, or leave the centred view` },
  { shortcut: 'relayout', label: t`Release the nodes and re-apply the forces` },
  { shortcut: 'search', label: t`Search the graph` },
  { shortcut: 'selectNeighbours', label: t`Select the neighbours, one link further at each press` },
  { shortcut: 'shortestPath', label: t`Highlight the shortest path between the two selected nodes, or stop highlighting it` },
  { shortcut: 'selectAll', label: t`Select all` },
  { shortcut: 'hide', label: t`Hide the selection` },
  { shortcut: 'showHidden', label: t`Show the hidden nodes` },
  { shortcut: 'menu', label: t`Open the menu of the element the keyboard is on` },
  { shortcut: 'legend', label: t`Show the legend, or hide it` },
  { shortcut: 'fullScreen', label: t`Show the graph full screen, or leave it` },
  { shortcut: 'escape', label: t`Clear the selection, leave the centred view, then leave full screen` },
  { shortcut: 'help', label: t`List these shortcuts` },
];

export const KeyCaps = ({ keys }: { keys: ReadonlyArray<string> }): ReactElement => (
  <span className="inline-flex items-center gap-0.5">
    {keys.map((key) => (
      <kbd key={key} className="min-w-5 rounded-sm border border-elevation-subtle-soft px-1 text-center font-[family-name:inherit] text-content-caption text-default-primary">
        {key}
      </kbd>
    ))}
  </span>
);

interface ShortcutsDialogProps {
  open: boolean,
  onOpenChange: (open: boolean) => void,
  /** The shortcuts this graph answers; the others are left out of the list. */
  available: ReadonlySet<GraphShortcut>,
  /** Whether the wheel zooms without a modifier. */
  isFullScreen: boolean,
  /** Called as the dialog closes, in place of the focus going where the library would put it. */
  onReturnFocus: () => void,
}

export const ShortcutsDialog = ({ open, onOpenChange, available, isFullScreen, onReturnFocus }: ShortcutsDialogProps): ReactElement => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent
      size="sm"
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        onReturnFocus();
      }}
    >
      <DialogTitle>{t`Keyboard shortcuts`}</DialogTitle>
      <DialogDescription>
        {t`They work while the pointer is over the graph or the focus is in it. The arrows move through its elements, and the canvas marks the one the keyboard is on: Enter selects it, Shift + Enter adds it to the selection.`}
      </DialogDescription>
      <DialogBody>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1.5">
          {shortcutLabels().filter(({ shortcut }) => available.has(shortcut)).map(({ shortcut, label }) => (
            <div key={shortcut} className="contents">
              <dt><KeyCaps keys={shortcutKeys(shortcut)} /></dt>
              <dd className="text-content-compact text-default-primary">{label}</dd>
            </div>
          ))}
          <div className="contents">
            <dt><KeyCaps keys={wheelZoomKeys(isFullScreen)} /></dt>
            <dd className="text-content-compact text-default-primary">{t`Zoom the graph`}</dd>
          </div>
        </dl>
      </DialogBody>
    </DialogContent>
  </Dialog>
);

interface ToolHintProps {
  label: string,
  shortcut?: GraphShortcut,
  /** What the label leaves out, on a line of its own. */
  note?: string,
  /** Why the tool does nothing now; the control then keeps its tab stop and its hint, `aria-disabled` rather than disabled. */
  reason?: string,
  children: ReactNode,
}

/** A tool's name, its key and, when it is off, why: inside a `TooltipHintProvider`. */
export const ToolHint = ({ label, shortcut, note, reason, children }: ToolHintProps): ReactElement => (
  <TooltipHint
    side="top"
    keepOpenOnPress={reason !== undefined}
    hint={(
      <span className="flex flex-col gap-0.5">
        <span>{shortcut === undefined ? label : `${label} (${shortcutText(shortcut)})`}</span>
        {note !== undefined && <span className="text-default-secondary">{note}</span>}
        {reason !== undefined && <span className="text-default-secondary">{reason}</span>}
      </span>
    )}
  >
    {children}
  </TooltipHint>
);
