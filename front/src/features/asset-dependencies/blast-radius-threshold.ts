import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'blast-radius-threshold';

/** Most of what a minor or unknown link carries is noise for "what stops", so a reader starts on the two others. */
const DEFAULT_THRESHOLD: ReadonlyArray<PrimaryToPrimaryLinkStrength> = ['critical', 'important'];

const read = (): ReadonlyArray<PrimaryToPrimaryLinkStrength> => {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null');
    return Array.isArray(stored) ? PRIMARY_TO_PRIMARY_LINK_STRENGTHS.filter((strength) => stored.includes(strength)) : DEFAULT_THRESHOLD;
  } catch {
    return DEFAULT_THRESHOLD;
  }
};

let current = read();
const listeners = new Set<() => void>();

/** Held for the browser tab's session, so the threshold a reader set follows them from one asset to the next. */
export const setBlastThreshold = (shown: ReadonlyArray<PrimaryToPrimaryLinkStrength>): void => {
  current = PRIMARY_TO_PRIMARY_LINK_STRENGTHS.filter((strength) => shown.includes(strength));
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // A storage the browser refuses leaves the threshold in memory for the page's life.
  }
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useBlastThreshold = (): ReadonlyArray<PrimaryToPrimaryLinkStrength> => useSyncExternalStore(subscribe, () => current);
