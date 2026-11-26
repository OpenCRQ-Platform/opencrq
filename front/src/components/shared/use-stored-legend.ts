import { useSyncExternalStore } from 'react';
import { createGraphOptionStore } from './graph-option-store';
import { parseStoredFoldedSections, parseStoredLegendVisible, toggledFoldedSections } from './column-graph-legend-utils';

const visibleStore = createGraphOptionStore('graph-legend-visible', parseStoredLegendVisible, String);
const foldedStore = createGraphOptionStore('graph-legend-folded', parseStoredFoldedSections, (folded) => JSON.stringify(folded));

/**
 * The reader's choices for a graph's legend: shown or not, `undefined` until they choose, and which
 * sections are folded. Shared by every graph without a `scope`, kept apart for a scoped one.
 */
export const useStoredLegend = (scope?: string): {
  stored: boolean | undefined,
  setStored: (visible: boolean) => void,
  folded: ReadonlyArray<string>,
  toggleFolded: (id: string) => void,
} => ({
  stored: useSyncExternalStore(visibleStore.subscribe, () => visibleStore.read(scope)),
  setStored: (visible) => visibleStore.set(scope, visible),
  folded: useSyncExternalStore(foldedStore.subscribe, () => foldedStore.read(scope)),
  toggleFolded: (id) => foldedStore.set(scope, toggledFoldedSections(foldedStore.read(scope), id)),
});
