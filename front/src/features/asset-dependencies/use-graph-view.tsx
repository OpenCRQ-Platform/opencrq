import { defaultParseSearch, useNavigate, useRouter, useRouterState } from '@tanstack/react-router';
import type { z } from 'zod';
import { useEffect, useRef, useState } from 'react';
import type { GraphHistory } from '../../components/shared/graph-history';
import type { FocusHops, FocusScope } from '../../components/shared/column-graph-focus-hops-utils';
import type { DependencyGraphSelection } from './dependency-graph-utils';
import type { GraphChange, GraphEntry, GraphEntryLog } from './graph-view-address-utils';
import type { DependencyGraphView } from './graph-view-options';
import type { UrlWriteOptions } from '../../hooks/utils/use-url-list-filters';
import { useUrlListFilters } from '../../hooks/utils/use-url-list-filters';
import { useGraphHistory } from '../../components/shared/graph-history';
import { viewAfterLeaving } from './blast-scenario-utils';
import { addressCentres, addressStepLabel, afterHistoryStep, changeReplaces, decodeSelection, encodeSelection, focusPatch, graphWrite, previousGraphEntry, recordGraphEntry, resolveGraphView, viewBeforeBlast } from './graph-view-address-utils';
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
  /** `false` keeps the state in React state of this hook: no address read or write, no history entry, no "Previous view". */
  inAddress?: boolean,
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
  /** The undo stack of the graph, which the caller provides to it through `GraphHistoryContext`. */
  history: GraphHistory,
}

type GraphViewFilters = z.infer<typeof graphViewAddressSchema>;

/** The graph's state, in the address or, for a card that shares its page with others, in this component. */
const useGraphViewFilters = (inAddress: boolean): { filters: GraphViewFilters, setFilters: (patch: AddressPatch, options?: UrlWriteOptions) => void } => {
  const address = useUrlListFilters(graphViewAddressSchema);
  const [local, setLocal] = useState<GraphViewFilters>(() => graphViewAddressSchema.parse({}));
  if (inAddress) {
    return address;
  }
  return { filters: local, setFilters: (patch) => setLocal((current) => ({ ...current, ...patch })) };
};

interface GraphSelectionOptions {
  inAddress?: boolean,
}

/** What the reader picked on the canvas, kept in the address: a click replaces the entry rather than adding one. */
export const useGraphSelection = (options?: GraphSelectionOptions): { selection: DependencyGraphSelection | null, setSelection: (selection: DependencyGraphSelection | null) => void } => {
  const { filters, setFilters } = useGraphViewFilters(options?.inAddress ?? true);
  return {
    selection: decodeSelection(filters.selected),
    setSelection: (next) => setFilters({ selected: encodeSelection(next) }, { replace: changeReplaces('selection') }),
  };
};

export const useGraphView = (options?: GraphViewOptions): GraphView => {
  const inAddress = options?.inAddress ?? true;
  const pageFocus = options?.pageFocus;
  const views = options?.views ?? DEPENDENCY_GRAPH_VIEWS;
  const remembered = options?.remembered ?? 'columns';
  const rememberView = options?.rememberView;
  const { filters, setFilters } = useGraphViewFilters(inAddress);
  const history = useGraphHistory();
  const historyRef = useRef(history);
  useEffect(() => {
    historyRef.current = history;
  });
  const router = useRouter();
  const navigate = useNavigate();
  const index = useRouterState({ select: (state) => state.location.state.__TSR_index });
  const graph = useRouterState({ select: (state) => state.location.pathname });
  const initialSearch = useRouterState({ select: (state) => state.location.searchStr });
  const [hadView] = useState(() => inAddress && new URLSearchParams(initialSearch).has('view'));
  // Set once the address holds a view of the reader's choosing, or the page wrote the remembered one: the remembered view may arrive after the first render.
  const decidedRef = useRef(hadView);
  // A step that changes what the graph draws drops the selection, which may not be in the new drawing, and a new view ends the focus.
  const write = (patch: AddressPatch, change: GraphChange): void => {
    decidedRef.current = true;
    const reset: AddressPatch = change === 'view' ? { selected: '', centres: [], unfocused: false } : (change === 'failing' ? { selected: '' } : {});
    const after: AddressPatch = { ...reset, ...patch };
    setFilters(after, graphWrite(change));
    // In the address, the history entry the write pushes is the step. A focus is the graph's own to record.
    if (!inAddress && (change === 'view' || change === 'failing')) {
      // Every key spelled out: one the schema left out, such as an unchosen view, has to be written back as missing.
      const { view, failing, reach, hops, centres, unfocused, selected } = filters;
      const before: AddressPatch = { view, failing, reach, hops, centres, unfocused, selected };
      const label = addressStepLabel(filters, { ...filters, ...after });
      if (label !== null) {
        history.record({ label, undo: () => setFilters(before), redo: () => setFilters(after) });
      }
    }
  };

  // Each history entry the graph pushes is a step, which Back and the Undo button both walk.
  useEffect(() => {
    if (!inAddress) {
      return;
    }
    const browser = router.history;
    const read = (location: TrackedLocation): { index: number, pathname: string, address: GraphViewFilters } => ({
      index: location.state.__TSR_index ?? 0,
      pathname: location.pathname,
      address: graphViewAddressSchema.parse(defaultParseSearch(location.search)),
    });
    let last = read(browser.location);
    return browser.subscribe(({ location, action }) => {
      const previous = last;
      last = read(location);
      if (last.pathname !== previous.pathname || action.type === 'REPLACE') {
        return;
      }
      if (action.type === 'PUSH') {
        const label = addressStepLabel(previous.address, last.address);
        if (label === null) {
          historyRef.current.dropRedo();
        } else {
          historyRef.current.recordPush(last.index, label, { back: () => browser.back(), forward: () => browser.forward() });
        }
        return;
      }
      if (last.index !== previous.index) {
        historyRef.current.browserMoved(last.index, last.index > previous.index);
      }
    });
  }, [router, inAddress]);

  // A visit without a view of its own opens on the one remembered, written so a shared address carries it.
  useEffect(() => {
    const seedView = viewAfterLeaving(remembered);
    if (decidedRef.current || seedView === 'columns' || !views.includes(seedView)) {
      return;
    }
    decidedRef.current = true;
    if (inAddress) {
      void navigate({ to: '.', search: (previous: Record<string, unknown>) => ({ ...previous, view: seedView }), replace: true });
    } else {
      setFilters({ view: seedView });
    }
  }, [navigate, remembered, views, inAddress, setFilters]);

  const addressView = filters.view ?? 'columns';
  const layout = resolveGraphView(addressView, filters.failing, views);
  useEffect(() => {
    if (!inAddress) {
      return;
    }
    trackHistory(router.history);
    entryLog = recordGraphEntry(entryLog, index, { graph, view: layout });
  }, [router, index, graph, layout, inAddress]);
  const previous: GraphEntry | null = inAddress ? previousGraphEntry(entryLog, index, graph) : null;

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
    selection: decodeSelection(filters.selected),
    setSelection: (next) => setFilters({ selected: encodeSelection(next) }, { replace: changeReplaces('selection') }),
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
    history,
  };
};
