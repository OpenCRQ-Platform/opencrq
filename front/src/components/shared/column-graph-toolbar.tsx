import { IconButton, Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger, MenuTrigger } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { EllipsisVertical, Info } from 'lucide-react';
import type { ReactElement, ReactNode, RefObject } from 'react';
import { cloneElement, Fragment, isValidElement, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ColumnGraphFilters } from './column-graph-filters-utils';
import type { GraphShortcut } from './column-graph-keyboard';
import type { ColumnGraphLegendContent } from './column-graph-legend';
import type { FocusForm, ToolbarGroupId } from './column-graph-toolbar-utils';
import { ColumnGraphFiltersMenu } from './column-graph-filters';
import { shortcutAria, shortcutText } from './column-graph-keyboard';
import { ToolHint } from './column-graph-shortcuts-dialog';
import { GRAPH_TOOLBAR_HEIGHT, planFocusForm, planToolbarOverflow, planToolbarSearch, TOOLBAR_GROUPS, TOOLBAR_SEARCH_FIELD_WIDTH } from './column-graph-toolbar-utils';
import { TooltipHint, TooltipHintProvider } from './tooltip-hint';
import { useRovingToolbar } from './use-roving-toolbar';

export interface ToolbarMenuEntry {
  id: string,
  label: string,
  icon?: ReactNode,
  shortcut?: GraphShortcut,
  /** Why the entry does nothing now: it stays in the menu, greyed out, with this under its label. */
  disabledReason?: string,
  /** A line under the label, where a disabled entry puts its reason instead. */
  caption?: string,
  /** What the entry counts, shown after its label. */
  count?: number,
  /** Set for one choice of several: whether it is the one in force. */
  checked?: boolean,
  onSelect?: () => void,
  /** A submenu, in place of `onSelect`. */
  entries?: ReadonlyArray<ToolbarMenuEntry>,
  separatorBefore?: boolean,
}

export interface ToolbarAction {
  id: string,
  group: ToolbarGroupId,
  /** Higher stays in the toolbar longer when it is short of room. Zero lives in "More actions" only. */
  priority: number,
  /** Stays in the toolbar whatever the room. */
  pinned?: boolean,
  label: string,
  icon: ReactNode,
  shortcut?: GraphShortcut,
  /** A line under the label in its hint, for what the label leaves out. */
  note?: string,
  /** A line under the label in the "More actions" menu, where a disabled action puts its reason instead. */
  caption?: string,
  /** Set for a toggle: whether it is on. */
  pressed?: boolean,
  /** Why the action does nothing now: the button keeps its tab stop and says it in its hint. */
  disabledReason?: string,
  onSelect?: () => void,
  /** A menu the button opens, in place of `onSelect`. */
  menu?: ReadonlyArray<ToolbarMenuEntry>,
}

interface ColumnGraphViewChoice<V extends string> {
  value: V,
  /** Says what the view answers: it is the button's name and its hint. */
  label: string,
  icon: ReactNode,
}

/** The views a graph offers, one on at a time, which sit in the Views group. */
export interface ColumnGraphViews<V extends string> {
  choices: ReadonlyArray<ColumnGraphViewChoice<V>>,
  value: V,
  onChange: (value: V) => void,
}

/** A figure of the drawing the card says in words, after the graph's own counters. */
export interface ToolbarCounter {
  id: string,
  label: string,
}

/** What a card puts in its graph's toolbar. */
export interface ColumnGraphToolbarSlots<V extends string = string> {
  views?: ColumnGraphViews<V>,
  /** Listed in an info button's tooltip, in place of the toolbar, when the toolbar has no room for them whole. */
  counters?: ReadonlyArray<ToolbarCounter>,
  /** Actions of the card's own, set among the toolbar's by their group and priority. */
  actions?: ReadonlyArray<ToolbarAction>,
  /** A Filters button with its menu, after the icon groups. */
  filters?: ColumnGraphFilters,
  /** The legend laid over the canvas's bottom left corner, which a toggle of the View group shows or hides. */
  legend?: ColumnGraphLegendContent,
}

/** OpenCTI sets the filters between the creation tools and the export. */
const FILTERS_FOLLOW: ReadonlySet<ToolbarGroupId> = new Set(['export', 'help']);

const groupLabels = (): Record<ToolbarGroupId, string> => ({
  history: t`History`,
  view: t`View`,
  views: t`Views`,
  arrange: t`Arrange`,
  selection: t`Selection`,
  edit: t`Edit`,
  export: t`Export`,
  help: t`Help`,
});

/** OpenCTI's graph draws its toolbar icons at 24 px, its context menu's at 20 px and those of "More actions" at 18 px, whatever size a caller gave. */
const TOOLBAR_ICON = 'size-6';
const MENU_ICON = 'size-5';
const MORE_ACTIONS_ICON = 'size-[18px]';

const sized = (icon: ReactNode, className: string): ReactNode => (isValidElement<{ className?: string }>(icon) ? cloneElement(icon, { className }) : icon);

const ShortcutCaption = ({ shortcut }: { shortcut: GraphShortcut }): ReactElement => (
  <kbd className="font-[family-name:inherit] text-content-caption leading-content-caption">{shortcutText(shortcut)}</kbd>
);

/** Room between two controls of the row, and its padding on each side. */
const GAP_PX = 4;
const PADDING_PX = 12;
/** An icon button and the gap after it. */
const ICON_WIDTH_PX = 40;

/**
 * A pointer that lands on the submenu in one move, rather than gliding to it, leaves the trigger
 * outside the area Radix grants for the crossing and hands the parent menu the focus, which closes
 * the submenu under the pointer. The point the pointer left the trigger at tells it landed there.
 */
const SubMenuEntry = ({ entry, entries, iconSize }: { entry: ToolbarMenuEntry, entries: ReadonlyArray<ToolbarMenuEntry>, iconSize: string }): ReactElement => {
  const contentRef = useRef<HTMLDivElement>(null);
  const exitRef = useRef<{ x: number, y: number } | null>(null);
  return (
    <MenuSub>
      <MenuSubTrigger
        startIcon={sized(entry.icon, iconSize)}
        disabled={entries.length === 0}
        onPointerEnter={() => {
          exitRef.current = null;
        }}
        onPointerLeave={(event) => {
          exitRef.current = { x: event.clientX, y: event.clientY };
        }}
      >
        {entry.label}
        {entry.caption !== undefined && <span className="block text-content-caption leading-content-caption">{entry.caption}</span>}
      </MenuSubTrigger>
      <MenuSubContent
        ref={contentRef}
        onFocusOutside={(event) => {
          const rect = contentRef.current?.getBoundingClientRect();
          const exit = exitRef.current;
          if (rect !== undefined && exit !== null && exit.x >= rect.left && exit.x <= rect.right && exit.y >= rect.top && exit.y <= rect.bottom) {
            event.preventDefault();
          }
        }}
      >
        <MenuEntries entries={entries} iconSize={iconSize} />
      </MenuSubContent>
    </MenuSub>
  );
};

export const MenuEntries = ({ entries, iconSize }: { entries: ReadonlyArray<ToolbarMenuEntry>, iconSize?: string }): ReactElement => (
  <>
    {entries.map((entry) => (
      <Fragment key={entry.id}>
        {entry.separatorBefore === true && <MenuSeparator />}
        {entry.entries === undefined
          ? (
            <MenuItem
              startIcon={sized(entry.icon, iconSize ?? MENU_ICON)}
              disabled={entry.disabledReason !== undefined}
              {...(entry.checked === undefined ? {} : { role: 'menuitemradio', 'aria-checked': entry.checked, selected: entry.checked })}
              onSelect={entry.onSelect}
              aria-keyshortcuts={entry.shortcut === undefined ? undefined : shortcutAria(entry.shortcut)}
              endIcon={entry.shortcut === undefined
                ? (entry.count === undefined ? undefined : <span className="text-default-secondary">{entry.count}</span>)
                : <ShortcutCaption shortcut={entry.shortcut} />}
            >
              {entry.label}
              {(entry.disabledReason ?? entry.caption) !== undefined && (
                <span className="block text-content-caption leading-content-caption">{entry.disabledReason ?? entry.caption}</span>
              )}
            </MenuItem>
          )
          : <SubMenuEntry entry={entry} entries={entry.entries} iconSize={iconSize ?? MENU_ICON} />}
      </Fragment>
    ))}
  </>
);

const ToolbarButton = ({ action }: { action: ToolbarAction }): ReactElement => {
  const isDisabled = action.disabledReason !== undefined;
  const button = (
    <IconButton
      priority="tertiary"
      active={action.pressed === true}
      aria-pressed={action.pressed}
      aria-disabled={isDisabled}
      aria-label={action.label}
      icon={sized(action.icon, TOOLBAR_ICON)}
      onClick={action.menu === undefined ? () => action.onSelect?.() : undefined}
    />
  );
  return (
    <ToolHint label={action.label} shortcut={action.shortcut} note={action.note} reason={action.disabledReason}>
      {action.menu === undefined
        ? button
        : (
          <Menu modal={false}>
            <MenuTrigger asChild>{button}</MenuTrigger>
            <MenuContent side="top" align="start">
              <MenuEntries entries={action.menu} />
            </MenuContent>
          </Menu>
        )}
    </ToolHint>
  );
};

/** What the toolbar has no room for, listed by group, a toggle that is on carrying its check. */
const MoreActions = ({ actions }: { actions: ReadonlyArray<ToolbarAction> }): ReactElement => {
  const labels = groupLabels();
  const groups = TOOLBAR_GROUPS.filter((group) => actions.some((action) => action.group === group));
  return (
    <Menu modal={false}>
      <ToolHint label={t`More actions`}>
        <MenuTrigger asChild>
          <IconButton priority="tertiary" aria-label={t`More actions`} icon={<EllipsisVertical className={TOOLBAR_ICON} aria-hidden />} />
        </MenuTrigger>
      </ToolHint>
      <MenuContent side="top" align="end">
        {groups.map((group, index) => (
          <Fragment key={group}>
            {index > 0 && <MenuSeparator />}
            <MenuLabel>{labels[group]}</MenuLabel>
            {actions.filter((action) => action.group === group).map((action) => (
              action.menu === undefined
                ? (
                  <MenuItem
                    key={action.id}
                    startIcon={sized(action.icon, MORE_ACTIONS_ICON)}
                    selected={action.pressed === true}
                    disabled={action.disabledReason !== undefined}
                    onSelect={action.onSelect}
                    aria-keyshortcuts={action.shortcut === undefined ? undefined : shortcutAria(action.shortcut)}
                    endIcon={action.shortcut === undefined ? undefined : <ShortcutCaption shortcut={action.shortcut} />}
                  >
                    {action.label}
                    {(action.disabledReason ?? action.caption) !== undefined && (
                      <span className="block text-content-caption leading-content-caption">{action.disabledReason ?? action.caption}</span>
                    )}
                  </MenuItem>
                )
                : (
                  <MenuEntries
                    key={action.id}
                    iconSize={MORE_ACTIONS_ICON}
                    entries={[{ id: action.id, label: action.label, icon: action.icon, caption: action.caption, entries: action.menu }]}
                  />
                )
            ))}
          </Fragment>
        ))}
      </MenuContent>
    </Menu>
  );
};

interface ColumnGraphToolbarProps {
  actions: ReadonlyArray<ToolbarAction>,
  /** The counters and what acts on the selection: pinned on the left, they give way to the icon groups last. */
  leading: ReactNode,
  /** The chip of a focus with its depth control, after the leading part: `overflow` leaves the chip alone. */
  focusChip?: ((form: FocusForm) => ReactNode) | null,
  /** The depth control as listed in "More actions" while the chip is in its `overflow` form. */
  focusHopsAction?: ToolbarAction | null,
  /** Secondary counters, in the room left once the groups are placed. */
  counters?: ReadonlyArray<ToolbarCounter>,
  /** After the groups, behind a Filters button. */
  filters?: ColumnGraphFilters,
  /**
   * On the right: given whether the toolbar has no room for the field, which then stands as an icon,
   * and the callback the field reports through whether it holds focus or text, which keeps it a field.
   */
  searchSlot?: (collapsed: boolean, onEngagedChange: (engaged: boolean) => void) => ReactNode,
  /** Draws a 2 px indeterminate bar along the top edge: the data under the drawing is being read again. */
  refreshing?: boolean,
  rootRef: RefObject<HTMLDivElement | null>,
  onPointerEnter: () => void,
  onPointerLeave: () => void,
}

/**
 * The one toolbar of a graph, docked under its canvas: the counters and the selection's actions,
 * then the actions by group, the slots and a "More actions" menu for what does not fit. One tab
 * stop, the arrows moving between its controls.
 */
export const ColumnGraphToolbar = ({ actions, leading, focusChip, focusHopsAction, counters: givenCounters, filters, searchSlot, refreshing, rootRef, onPointerEnter, onPointerLeave }: ColumnGraphToolbarProps): ReactElement => {
  const counters = givenCounters ?? [];
  const rowRef = useRef<HTMLDivElement>(null);
  const [rowWidth, setRowWidth] = useState(0);
  const [pinnedWidth, setPinnedWidth] = useState(0);
  const [searchEngaged, setSearchEngaged] = useState(false);
  const [countersWidth, setCountersWidth] = useState(0);
  const countersTextRef = useRef<HTMLDivElement>(null);
  const [chipWidths, setChipWidths] = useState({ full: 0, compact: 0, only: 0 });
  const fullChipRef = useRef<HTMLDivElement>(null);
  const compactChipRef = useRef<HTMLDivElement>(null);
  const onlyChipRef = useRef<HTMLDivElement>(null);
  const roving = useRovingToolbar(rowRef, 'horizontal');

  const measure = (): void => {
    const row = rowRef.current;
    if (row === null) {
      return;
    }
    const width = row.getBoundingClientRect().width;
    setRowWidth((current) => (Math.abs(current - width) > 0.5 ? width : current));
    const pinned = [...row.querySelectorAll<HTMLElement>(':scope > [data-toolbar-pinned]')]
      .reduce((sum, element) => sum + Math.ceil(element.scrollWidth) + GAP_PX, 0);
    setPinnedWidth((current) => (Math.abs(current - pinned) > 1 ? pinned : current));
    const text = countersTextRef.current;
    if (text !== null) {
      const natural = Math.ceil(text.scrollWidth);
      setCountersWidth((current) => (current === natural ? current : natural));
    }
    const full = Math.ceil(fullChipRef.current?.scrollWidth ?? 0);
    const compact = Math.ceil(compactChipRef.current?.scrollWidth ?? 0);
    const only = Math.ceil(onlyChipRef.current?.scrollWidth ?? 0);
    setChipWidths((current) => (current.full === full && current.compact === compact && current.only === only ? current : { full, compact, only }));
  };
  // After every render, since what the pinned parts hold changes with the selection.
  useLayoutEffect(measure);
  useEffect(() => {
    const row = rowRef.current;
    if (row === null) {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, []);

  const hasChip = focusChip !== undefined && focusChip !== null;
  const renderChip = (form: FocusForm): ReactNode => (hasChip ? focusChip(form) : null);
  const chipOnlyRoom = hasChip ? chipWidths.only + GAP_PX : 0;
  const roomBeforeSearch = rowWidth > 0 ? rowWidth - PADDING_PX * 2 - pinnedWidth - chipOnlyRoom : Number.POSITIVE_INFINITY;
  const searchMode = searchSlot === undefined ? null : (searchEngaged ? 'field' : planToolbarSearch(actions, roomBeforeSearch));
  const searchWidth = searchMode === 'field' ? TOOLBAR_SEARCH_FIELD_WIDTH : (searchMode === 'icon' ? ICON_WIDTH_PX : 0);
  // The flexible gap between the groups and the search keeps its own gap on either side, whatever its width.
  const roomAfterSearch = roomBeforeSearch - searchWidth - GAP_PX;
  const hopsExtra = chipWidths.compact - chipWidths.only;
  const chipForm: FocusForm = hasChip ? planFocusForm(actions, roomAfterSearch, chipWidths.full - chipWidths.compact, hopsExtra) : 'full';
  const chipExtra = chipForm === 'full' ? chipWidths.full - chipWidths.only : (chipForm === 'compact' ? hopsExtra : 0);
  const roomForActions = roomAfterSearch - (hasChip ? chipExtra : 0);
  const planned = planToolbarOverflow(actions, roomForActions);
  // The counters fold into their info button when the room the actions leave cannot hold their text, and the button then takes room of its own.
  const hasCounters = counters.length > 0;
  const countersFold = hasCounters && Number.isFinite(roomForActions) && countersWidth + GAP_PX > roomForActions - planned.used;
  const afterFold = countersFold ? planToolbarOverflow(actions, roomForActions - ICON_WIDTH_PX) : planned;
  const overflowedHops = hasChip && chipForm === 'overflow' && focusHopsAction !== undefined && focusHopsAction !== null ? focusHopsAction : null;
  const hopsOverflowed = overflowedHops !== null;
  // The depth in "More actions" gives that button a reason to exist, and it takes room of its own.
  const plan = hopsOverflowed && afterFold.overflowed.length === 0
    ? planToolbarOverflow(actions, roomForActions - (countersFold ? ICON_WIDTH_PX : 0) - ICON_WIDTH_PX)
    : afterFold;
  const overflowed = [...actions.filter((action) => !plan.shown.has(action.id)), ...(overflowedHops === null ? [] : [overflowedHops])];
  const labels = groupLabels();
  const shownGroups = TOOLBAR_GROUPS.filter((group) => (hasChip && group === 'arrange') || actions.some((action) => action.group === group && plan.shown.has(action.id)));
  const hasLeading = leading !== null;
  const groupsBeforeFilters = shownGroups.filter((group) => !FILTERS_FOLLOW.has(group));
  const groupsAfterFilters = shownGroups.filter((group) => FILTERS_FOLLOW.has(group));
  const renderGroup = (group: ToolbarGroupId, divided: boolean): ReactNode => (
    <Fragment key={group}>
      {divided && <span aria-hidden className="mx-1.5 h-6 shrink-0 border-l border-elevation-subtle-soft" />}
      <div role="group" aria-label={labels[group]} className="flex shrink-0 items-center gap-1">
        {actions.filter((action) => action.group === group && plan.shown.has(action.id)).map((action) => (
          <ToolbarButton key={action.id} action={action} />
        ))}
        {hasChip && group === 'arrange' && renderChip(chipForm)}
      </div>
    </Fragment>
  );

  return (
    <div
      ref={rootRef}
      data-column-graph-toolbar=""
      className="relative z-10 shrink-0 border-t border-elevation-subtle-soft bg-[var(--fds-bg-elevation-default-layer-1)]"
      style={{ height: GRAPH_TOOLBAR_HEIGHT }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      {refreshing === true && (
        <div role="progressbar" aria-label={t`Updating the graph`} className="pointer-events-none absolute inset-x-0 -top-px h-0.5 overflow-hidden">
          <span className="graph-progress-bar block h-full" />
        </div>
      )}
      {hasChip && rowWidth > 0 && (
        <TooltipHintProvider>
          <div inert aria-hidden className="pointer-events-none invisible absolute left-0 top-0 flex">
            <div ref={fullChipRef} className="flex shrink-0 items-center">{renderChip('full')}</div>
            <div ref={compactChipRef} className="flex shrink-0 items-center">{renderChip('compact')}</div>
            <div ref={onlyChipRef} className="flex shrink-0 items-center">{renderChip('overflow')}</div>
          </div>
        </TooltipHintProvider>
      )}
      <div
        ref={rowRef}
        role="toolbar"
        aria-label={t`Graph toolbar`}
        aria-orientation="horizontal"
        className="flex size-full flex-nowrap items-center gap-1 px-3 [overflow:clip_visible]"
        onFocus={roving.onFocus}
        onKeyDown={roving.onKeyDown}
      >
        <TooltipHintProvider>
          {hasLeading && (
            <div data-toolbar-pinned="" className="flex shrink-0 items-center gap-1">{leading}</div>
          )}
          {hasCounters && (
            <div className="relative flex h-6 min-w-0 shrink items-center overflow-hidden text-content-caption leading-content-caption text-default-secondary">
              <div ref={countersTextRef} aria-hidden={countersFold} className={countersFold ? 'invisible absolute flex whitespace-nowrap' : 'flex items-center gap-x-2 whitespace-nowrap'}>
                {counters.map((counter, index) => (
                  <span key={counter.id} className="inline-flex h-6 items-center gap-x-2 whitespace-nowrap">
                    {index > 0 && <span aria-hidden>·</span>}
                    {counter.label}
                  </span>
                ))}
              </div>
              {countersFold && (
                <TooltipHint
                  hint={(
                    <span className="flex flex-col gap-0.5">
                      {counters.map((counter) => <span key={counter.id}>{counter.label}</span>)}
                    </span>
                  )}
                >
                  <IconButton
                    priority="tertiary"
                    aria-label={counters.map((counter) => counter.label).join(', ')}
                    icon={<Info className={TOOLBAR_ICON} aria-hidden />}
                  />
                </TooltipHint>
              )}
            </div>
          )}
          {groupsBeforeFilters.map((group, index) => renderGroup(group, index > 0 || hasLeading || hasCounters))}
          {filters !== undefined && (
            <div data-toolbar-pinned="" className="flex shrink-0 items-center gap-1">
              {(groupsBeforeFilters.length > 0 || hasLeading || hasCounters) && <span aria-hidden className="mx-1.5 h-6 shrink-0 border-l border-elevation-subtle-soft" />}
              <ColumnGraphFiltersMenu filters={filters} />
            </div>
          )}
          {groupsAfterFilters.map((group, index) => renderGroup(group, index > 0 || groupsBeforeFilters.length > 0 || filters !== undefined || hasLeading || hasCounters))}
          <span className="min-w-0 flex-1" />
          {searchSlot !== undefined && searchSlot(searchMode === 'icon', setSearchEngaged)}
          {overflowed.length > 0 && <MoreActions actions={overflowed} />}
        </TooltipHintProvider>
      </div>
    </div>
  );
};
