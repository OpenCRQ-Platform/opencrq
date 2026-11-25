import { useSyncExternalStore } from 'react';
import { parseStoredFoldedSections, parseStoredLegendVisible, toggledFoldedSections } from './column-graph-legend-utils';

const STORAGE_KEY = 'graph-legend-visible';
const FOLDED_KEY = 'graph-legend-folded';

const read = (): boolean | undefined => {
  try {
    return parseStoredLegendVisible(localStorage.getItem(STORAGE_KEY));
  } catch {
    return undefined;
  }
};

const readFolded = (): ReadonlyArray<string> => {
  try {
    return parseStoredFoldedSections(localStorage.getItem(FOLDED_KEY));
  } catch {
    return [];
  }
};

let current = read();
let currentFolded = readFolded();
const listeners = new Set<() => void>();

const setStored = (visible: boolean): void => {
  current = visible;
  try {
    localStorage.setItem(STORAGE_KEY, String(visible));
  } catch {
    // A storage the browser refuses leaves the choice in memory for the page's life.
  }
  listeners.forEach((listener) => listener());
};

const toggleFolded = (id: string): void => {
  currentFolded = toggledFoldedSections(currentFolded, id);
  try {
    localStorage.setItem(FOLDED_KEY, JSON.stringify(currentFolded));
  } catch {
    // A storage the browser refuses leaves the choice in memory for the page's life.
  }
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The reader's choices for the legend of every graph: shown or not, `undefined` until they choose, and which sections are folded. */
export const useStoredLegend = (): {
  stored: boolean | undefined,
  setStored: (visible: boolean) => void,
  folded: ReadonlyArray<string>,
  toggleFolded: (id: string) => void,
} => ({
  stored: useSyncExternalStore(subscribe, () => current),
  setStored,
  folded: useSyncExternalStore(subscribe, () => currentFolded),
  toggleFolded,
});
