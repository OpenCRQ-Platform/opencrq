import { useSyncExternalStore } from 'react';
import { parseStoredLegendVisible } from './column-graph-legend-utils';

const STORAGE_KEY = 'graph-legend-visible';

const read = (): boolean | undefined => {
  try {
    return parseStoredLegendVisible(localStorage.getItem(STORAGE_KEY));
  } catch {
    return undefined;
  }
};

let current = read();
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

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The reader's choice for the legend of every graph, `undefined` until they make one. */
export const useStoredLegendVisible = (): { stored: boolean | undefined, setStored: (visible: boolean) => void } => ({
  stored: useSyncExternalStore(subscribe, () => current),
  setStored,
});
