import { useSyncExternalStore } from 'react';
import { parseStoredLegendCollapsed } from './dependency-graph-legend-utils';

const STORAGE_KEY = 'dependency-graph-legend-collapsed';

const read = (): boolean | undefined => {
  try {
    return parseStoredLegendCollapsed(localStorage.getItem(STORAGE_KEY));
  } catch {
    return undefined;
  }
};

let current = read();
const listeners = new Set<() => void>();

const setStored = (collapsed: boolean): void => {
  current = collapsed;
  try {
    localStorage.setItem(STORAGE_KEY, String(collapsed));
  } catch {
    // A storage the browser refuses leaves the choice in memory for the page's life.
  }
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The reader's choice for the legend of every dependency graph, `undefined` until they make one. */
export const useStoredLegendCollapsed = (): { stored: boolean | undefined, setStored: (collapsed: boolean) => void } => ({
  stored: useSyncExternalStore(subscribe, () => current),
  setStored,
});
