import { useSyncExternalStore } from 'react';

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

/** Held for the browser tab's session, so the reading a reader chose follows them from one graph to the next. */
export const setGraphLeftToRight = (leftToRight: boolean): void => {
  current = leftToRight;
  try {
    sessionStorage.setItem(STORAGE_KEY, String(leftToRight));
  } catch {
    // A storage the browser refuses leaves the choice in memory for the page's life.
  }
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useGraphLeftToRight = (): boolean => useSyncExternalStore(subscribe, () => current);
