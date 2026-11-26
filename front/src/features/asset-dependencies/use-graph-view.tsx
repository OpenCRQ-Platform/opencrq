import { t } from '@lingui/core/macro';
import { defaultParseSearch, useNavigate, useRouter, useRouterState } from '@tanstack/react-router';
import { Undo2 } from 'lucide-react';
import type { z } from 'zod';
import { useEffect, useRef, useState } from 'react';
import type { ColumnGraphToolbarSlots, ToolbarAction } from '../../components/shared/column-graph-toolbar';
import type { FocusHops, FocusScope } from '../../components/shared/column-graph-focus-hops-utils';
import type { DependencyGraphSelection } from './dependency-graph-utils';
import type { GraphChange, GraphEntry, GraphEntryLog } from './graph-view-address-utils';
import type { DependencyGraphView } from './graph-view-options';
import { useUrlListFilters } from '../../hooks/utils/use-url-list-filters';
import { viewAfterLeaving } from './blast-scenario-utils';
import { addressCentres, afterHistoryStep, changeReplaces, decodeSelection, encodeSelection, focusPatch, graphWrite, previousGraphEntry, recordGraphEntry, resolveGraphView, viewBeforeBlast } from './graph-view-address-utils';
import { graphViewAddressSchema } from './graph-view-search';
import { DEPENDENCY_GRAPH_VIEWS } from './graph-view-options';

type AddressPatch = Partial<z.infer<typeof graphViewAddressSchema>>;

/**
 * In memory, for the tab's life: the page and the view each history entry showed. A reload forgets
 * them, so the button stays off until the reader has made a step of their own.
 */
let entryLog: GraphEntryLog = {};
const trackedHistories = new WeakSet<object>();

interface TrackedLocation {
  pathname: string,
  search: string,
  state: { __TSR_index?: number },
}

/** Every step is recorded as it happens, so an entry a fast Back or Forward went through without the graph mounting is still known. */
const trackHistory = (history: { subscribe: (callback: (event: { location: TrackedLocation, action: { type: string } }) => void) => () => void }): void => {
  if (trackedHistories.has(history)) {
    return;
  }
  trackedHistories.add(history);
  history.subscribe(({ location, action }) => {
    const index = location.state.__TSR_index ?? 0;
    const address = graphViewAddressSchema.parse(defaultParseSearch(location.search));
    entryLog = afterHistoryStep(entryLog, { action: action.type, index, pathname: location.pathname });
    entryLog = recordGraphEntry(entryLog, index, { graph: location.pathname, view: resolveGraphView(address.view ?? 'columns', address.failing, DEPENDENCY_GRAPH_VIEWS) });
  });
};

interface GraphViewOptions {
  pageFocus?: ReadonlyArray<string>,
  views?: ReadonlyArray<DependencyGraphView>,
  remembered?: DependencyGraphView,
  rememberView?: (view: DependencyGraphView) => void,
}

interface GraphView {
  layout: DependencyGraphView,
  /** The address's own view, which a blast radius opened from it leaves it as. */
  view: DependencyGraphView,
  /** The view the blast radius is left for, while it is on screen and one is known. */
  previousView: Exclude<DependencyGraphView, 'blast'> | null,
  failing: ReadonlyArray<string>,
  reach: FocusHops,
  /** Opens the blast radius of these assets: `reach` left out, the address keeps what it holds. */
  show: (ids: Array<string>, reach?: FocusHops) => void,
  /** Ends the scenario, going back in the history when that is where it came from. */
  leave: () => void,
  switchView: (next: DependencyGraphView) => void,
  write: (patch: AddressPatch, change: GraphChange) => void,
  selection: DependencyGraphSelection | null,
  setSelection: (selection: DependencyGraphSelection | null) => void,
  centres: Array<string>,
  /** The graph's own focus, written to the address when it is not already there: an end the drawing caused (`dropped`) is not the reader's. */
  onFocusChange: (focus: FocusScope | null, dropped?: boolean) => void,
  toolbarAction: ToolbarAction,
}

/** What the reader picked on the canvas, kept in the address: a click replaces the entry rather than adding one. */
export const useGraphSelection = (): { selection: DependencyGraphSelection | null, setSelection: (selection: DependencyGraphSelection | null) => void } => {
  const { filters, setFilters } = useUrlListFilters(graphViewAddressSchema);
  return {
    selection: decodeSelection(filters.selected),
    setSelection: (next) => setFilters({ selected: encodeSelection(next) }, { replace: changeReplaces('selection') }),
  };
};

export const useGraphView = (options?: GraphViewOptions): GraphView => {
  const pageFocus = options?.pageFocus;
  const views = options?.views ?? DEPENDENCY_GRAPH_VIEWS;
  const remembered = options?.remembered ?? 'columns';
  const rememberView = options?.rememberView;
  const { filters, setFilters } = useUrlListFilters(graphViewAddressSchema);
  const selection = useGraphSelection();
  const router = useRouter();
  const navigate = useNavigate();
  const index = useRouterState({ select: (state) => state.location.state.__TSR_index });
  const graph = useRouterState({ select: (state) => state.location.pathname });
  const initialSearch = useRouterState({ select: (state) => state.location.searchStr });
  const [hadView] = useState(() => new URLSearchParams(initialSearch).has('view'));
  // Set once the address holds a view of the reader's choosing, or the page wrote the remembered one: the remembered view may arrive after the first render.
  const decidedRef = useRef(hadView);
  // A step that changes what the graph draws drops the selection, which may not be in the new drawing, and a new view ends the focus.
  const write = (patch: AddressPatch, change: GraphChange): void => {
    decidedRef.current = true;
    const reset: AddressPatch = change === 'view' ? { selected: '', centres: [], unfocused: false } : (change === 'failing' ? { selected: '' } : {});
    setFilters({ ...reset, ...patch }, graphWrite(change));
  };

  // A visit without a view of its own opens on the one remembered, written so a shared address carries it.
  useEffect(() => {
    const seedView = viewAfterLeaving(remembered);
    if (decidedRef.current || seedView === 'columns' || !views.includes(seedView)) {
      return;
    }
    decidedRef.current = true;
    void navigate({ to: '.', search: (previous: Record<string, unknown>) => ({ ...previous, view: seedView }), replace: true });
  }, [navigate, remembered, views]);

  const addressView = filters.view ?? 'columns';
  const layout = resolveGraphView(addressView, filters.failing, views);
  useEffect(() => {
    trackHistory(router.history);
    entryLog = recordGraphEntry(entryLog, index, { graph, view: layout });
  }, [router, index, graph, layout]);
  const previous: GraphEntry | null = previousGraphEntry(entryLog, index, graph);

  const goBack = (): void => router.history.back();
  const leaveTo = viewBeforeBlast(addressView, remembered);
  const previousView = layout !== 'blast' ? null : (addressView === 'blast' ? (previous !== null && previous.view !== 'blast' ? previous.view : null) : addressView);

  return {
    layout,
    view: addressView,
    previousView,
    failing: filters.failing,
    reach: filters.reach,
    show: (ids, reach) => write(reach === undefined ? { failing: ids } : { failing: ids, reach }, 'failing'),
    leave: () => {
      if (previous !== null && previous.view === leaveTo) {
        goBack();
        return;
      }
      write({ view: leaveTo, failing: [], reach: 'all' }, 'view');
    },
    switchView: (next) => {
      if (next === layout) {
        return;
      }
      decidedRef.current = true;
      if (next === 'blast') {
        write({ view: 'blast' }, 'view');
        return;
      }
      rememberView?.(next);
      write({ view: next, failing: [], reach: 'all' }, 'view');
    },
    write,
    ...selection,
    centres: addressCentres(filters, pageFocus),
    onFocusChange: (focus, dropped) => {
      if (focus === null && dropped === true) {
        return;
      }
      const patch = focusPatch(focus?.centreIds ?? [], filters, pageFocus);
      if (patch !== null) {
        write(patch, 'focus');
      }
    },
    toolbarAction: {
      id: 'previous-view',
      group: 'arrange',
      priority: 66,
      label: t`Previous view`,
      icon: <Undo2 className="size-4" aria-hidden />,
      disabledReason: previous === null ? t`No previous view of this graph` : undefined,
      onSelect: goBack,
    },
  };
};

export const withPreviousView = <V extends string>(toolbar: ColumnGraphToolbarSlots<V>, action: ToolbarAction): ColumnGraphToolbarSlots<V> => ({
  ...toolbar,
  actions: [...(toolbar.actions ?? []), action],
});
