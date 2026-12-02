import { t } from '@lingui/core/macro';

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);

export type GraphShortcut =
  | 'fit'
  | 'fitSelection'
  | 'zoomIn'
  | 'zoomOut'
  | 'locate'
  | 'relayout'
  | 'focus'
  | 'search'
  | 'selectNeighbours'
  | 'shortestPath'
  | 'hide'
  | 'showHidden'
  | 'selectAll'
  | 'fullScreen'
  | 'legend'
  | 'escape'
  | 'menu'
  | 'undo'
  | 'redo'
  | 'help';

type KeyEvent = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>;

/** The shortcut a key stands for on a graph, or `null`. Letters are read in either case but for those Shift changes. */
export const shortcutOf = (event: KeyEvent): GraphShortcut | null => {
  const command = event.ctrlKey || event.metaKey;
  if (!command && !event.altKey && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
    return 'menu';
  }
  if (command && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'a') {
    return 'selectAll';
  }
  if (command && !event.altKey && event.key.toLowerCase() === 'z') {
    return event.shiftKey ? 'redo' : 'undo';
  }
  if (command && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'y') {
    return 'redo';
  }
  if (command || event.altKey) {
    return null;
  }
  switch (event.key.length === 1 ? event.key.toLowerCase() : event.key) {
    case 'f':
      return event.shiftKey ? 'fitSelection' : 'fit';
    case '+':
    case '=':
      return 'zoomIn';
    case '-':
    case '_':
      return 'zoomOut';
    case 'l':
      return event.shiftKey ? null : 'locate';
    case 'c':
      return event.shiftKey ? null : 'focus';
    case 'r':
      return event.shiftKey ? null : 'relayout';
    case 'g':
      return event.shiftKey ? null : 'legend';
    case '/':
      return 'search';
    case 'n':
      return event.shiftKey ? null : 'selectNeighbours';
    case 'p':
      return event.shiftKey ? null : 'shortestPath';
    case 'h':
      return event.shiftKey ? 'showHidden' : 'hide';
    case 'm':
      return event.shiftKey ? 'fullScreen' : null;
    case '?':
      return 'help';
    case 'Escape':
      return 'escape';
    default:
      return null;
  }
};

/** The keys of each shortcut as the reader presses them, in the spelling of their keyboard. */
export const shortcutKeys = (shortcut: GraphShortcut, isMac = IS_MAC): Array<string> => {
  const shiftKey = t`Shift`;
  const keys: Record<GraphShortcut, Array<string>> = {
    fit: ['F'],
    fitSelection: [shiftKey, 'F'],
    zoomIn: ['+'],
    zoomOut: ['-'],
    locate: ['L'],
    relayout: ['R'],
    focus: ['C'],
    search: ['/'],
    selectNeighbours: ['N'],
    shortestPath: ['P'],
    hide: ['H'],
    showHidden: [shiftKey, 'H'],
    selectAll: [isMac ? '⌘' : t`Ctrl`, 'A'],
    fullScreen: [shiftKey, 'M'],
    legend: ['G'],
    escape: [t`Esc`],
    menu: [shiftKey, 'F10'],
    undo: [isMac ? '⌘' : t`Ctrl`, 'Z'],
    redo: [isMac ? '⌘' : t`Ctrl`, shiftKey, 'Z'],
    help: ['?'],
  };
  return keys[shortcut];
};

/** The shortcut as a tooltip or a menu writes it, its keys joined by `+`: "Shift+F". */
export const shortcutText = (shortcut: GraphShortcut, isMac = IS_MAC): string => shortcutKeys(shortcut, isMac).join('+');

/** The shortcut as `aria-keyshortcuts` writes it: its keys joined by `+`, the Escape key and the modifiers by their DOM names. */
export const shortcutAria = (shortcut: GraphShortcut, isMac = IS_MAC): string => {
  // eslint-disable-next-line lingui/no-unlocalized-strings -- aria-keyshortcuts key names, not copy
  const names: Record<string, string> = { [t`Esc`]: 'Escape', [t`Shift`]: 'Shift', [t`Ctrl`]: 'Control', '⌘': 'Meta' };
  return shortcutKeys(shortcut, isMac).map((key) => names[key] ?? key).join('+');
};

/** What zooms the graph by the wheel: the wheel alone in full screen, else with the modifier that keeps the page's own scrolling. */
export const wheelZoomKeys = (inFullScreen: boolean, isMac = IS_MAC): Array<string> => {
  const wheel = t`Wheel`;
  return inFullScreen ? [wheel] : [isMac ? '⌘' : t`Ctrl`, wheel];
};

/** Whether the key belongs to what the reader is typing into, or to a control that answers it itself. */
export const isTypingTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** An open dialog, drawer or menu owns the keyboard, its own shortcuts included. */
export const isOverlayOpen = (root: ParentNode = document): boolean =>
  root.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]') !== null;

/** Where an arrow, a page key, Home or End moves the keyboard in a list of `count` entries, or `null`. */
export const listIndexAfter = (key: string, index: number, count: number): number | null => {
  if (count === 0) {
    return null;
  }
  const last = count - 1;
  const steps: Partial<Record<string, number>> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, PageDown: 10, PageUp: -10 };
  const step = steps[key];
  if (step !== undefined) {
    return Math.max(0, Math.min(last, index + step));
  }
  if (key === 'Home') {
    return 0;
  }
  return key === 'End' ? last : null;
};

/** Where an arrow, Home or End moves the focus in a toolbar of `count` controls, round the ends. */
export const toolbarIndexAfter = (key: string, index: number, count: number): number | null => {
  if (count === 0) {
    return null;
  }
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (index + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (index - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
};

/**
 * The control holding the one tab stop of a toolbar of `count` controls: the one last used, else the
 * first. `null` when none is reachable, which leaves the stops as they are rather than clearing them.
 */
export const toolbarTabStop = (activeIndex: number, count: number): number | null => {
  if (count === 0) {
    return null;
  }
  return activeIndex >= 0 && activeIndex < count ? activeIndex : 0;
};
