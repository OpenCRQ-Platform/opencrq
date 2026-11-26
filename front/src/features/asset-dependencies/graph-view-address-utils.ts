import type { DependencyGraphSelection } from './dependency-graph-utils';
import type { DependencyGraphView } from './graph-view-options';
import { sameCentreIds } from '../../components/shared/column-graph-focus-hops-utils';
import { viewAfterLeaving } from './blast-scenario-utils';

/** What a reader does to a graph that the address records. */
export type GraphChange = 'view' | 'focus' | 'depth' | 'failing' | 'filter' | 'selection';

/** Only a click on a node or a link replaces the entry: every other change is a step the reader may want back. */
export const changeReplaces = (change: GraphChange): boolean => change === 'selection';

export const graphWrite = (change: GraphChange): { replace: boolean } => ({ replace: changeReplaces(change) });

export const MAX_CENTRES = 12;

/** The toolbar action that steps back through the address's history. */
export const PREVIOUS_VIEW_ACTION_ID = 'previous-view';

/** The actions a card whose state is not in the address offers: none of them goes back through a history it does not write. */
export const withoutPreviousView = <A extends { id: string }>(actions: ReadonlyArray<A> | undefined): Array<A> | undefined =>
  actions?.filter((action) => action.id !== PREVIOUS_VIEW_ACTION_ID);

export const encodeSelection = (selection: DependencyGraphSelection | null): string => (selection === null ? '' : `${selection.kind}:${selection.id}`);

export const decodeSelection = (text: string): DependencyGraphSelection | null => {
  const separator = text.indexOf(':');
  const kind = text.slice(0, separator);
  const id = text.slice(separator + 1);
  return separator > 0 && id !== '' && (kind === 'node' || kind === 'edge') ? { kind, id } : null;
};

interface AddressedFocus {
  centres: ReadonlyArray<string>,
  unfocused: boolean,
}

/** The nodes the graph is centred on according to the address: its own, else those the page opens on unless the reader left them. */
export const addressCentres = ({ centres, unfocused }: AddressedFocus, pageFocus: ReadonlyArray<string> = []): Array<string> => {
  if (unfocused) {
    return [];
  }
  return centres.length > 0 ? centres.slice(0, MAX_CENTRES) : [...pageFocus];
};

/** What the address must say for a focus on `centres`, `null` when it says it already. */
export const focusPatch = (
  centres: ReadonlyArray<string>,
  address: AddressedFocus,
  pageFocus: ReadonlyArray<string> = [],
): { centres: Array<string>, unfocused: boolean } | null => {
  if (sameCentreIds(centres, addressCentres(address, pageFocus))) {
    return null;
  }
  return centres.length === 0
    ? { centres: [], unfocused: pageFocus.length > 0 }
    : { centres: centres.slice(0, MAX_CENTRES), unfocused: false };
};

/**
 * The view on screen: the blast radius while assets fail, else the address's view. `allowed` leaves
 * out a view a surface does not offer.
 */
export const resolveGraphView = (
  view: DependencyGraphView,
  failing: ReadonlyArray<string>,
  allowed: ReadonlyArray<DependencyGraphView>,
): DependencyGraphView => {
  if (failing.length > 0 && allowed.includes('blast')) {
    return 'blast';
  }
  return allowed.includes(view) ? view : (allowed[0] ?? 'columns');
};

/** The view a blast radius is left for: the address's own, and the one the page remembers when that is the blast radius itself. */
export const viewBeforeBlast = (view: DependencyGraphView, remembered: DependencyGraphView): Exclude<DependencyGraphView, 'blast'> =>
  view === 'blast' ? viewAfterLeaving(remembered) : view;

/** What the browser's history says of one entry of this tab: the graph it showed and the view it drew. */
export interface GraphEntry {
  graph: string,
  view: DependencyGraphView,
}

export type GraphEntryLog = Readonly<Record<number, GraphEntry>>;

export const recordGraphEntry = (log: GraphEntryLog, index: number, entry: GraphEntry): GraphEntryLog => {
  const known = log[index];
  return known !== undefined && known.graph === entry.graph && known.view === entry.view ? log : { ...log, [index]: entry };
};

/** The entry before `index`, when it showed the same graph: the one "Previous view" goes back to. */
export const previousGraphEntry = (log: GraphEntryLog, index: number, graph: string): GraphEntry | null => {
  const previous = index > 0 ? log[index - 1] : undefined;
  return previous?.graph === graph ? previous : null;
};

export interface HistoryStep {
  action: string,
  index: number,
  pathname: string,
}

/**
 * What the log still holds true after the history moved. A push cuts every entry from the new one
 * on off, and a replace that lands on another page takes the entry's graph away. A graph on screen
 * records its entry again once it renders.
 */
export const afterHistoryStep = (log: GraphEntryLog, { action, index, pathname }: HistoryStep): GraphEntryLog => {
  const entries = Object.entries(log);
  const kept = action === 'PUSH'
    ? entries.filter(([key]) => Number(key) < index)
    : entries.filter(([key, entry]) => !(action === 'REPLACE' && Number(key) === index && entry.graph !== pathname));
  return kept.length === entries.length ? log : Object.fromEntries(kept);
};
