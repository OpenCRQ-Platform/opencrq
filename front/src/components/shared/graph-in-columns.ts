import { useSyncExternalStore } from 'react';

/** Unlike the names here: a new key would drop the choice open sessions already stored. */
const STORAGE_KEY = 'graph-left-to-right';

const read = (): boolean => {
  try {
    return sessionStorage.getItem(STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
};

let current = read();
const listeners = new Set<() => void>();

/** Held for the browser tab's session, so the arrangement a reader chose follows them from one graph to the next. */
export const setGraphInColumns = (inColumns: boolean): void => {
  current = inColumns;
  try {
    sessionStorage.setItem(STORAGE_KEY, String(inColumns));
  } catch {
    // A storage the browser refuses leaves the choice in memory for the page's life.
  }
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useGraphInColumns = (): boolean => useSyncExternalStore(subscribe, () => current);
