import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { useSyncExternalStore } from 'react';
import { useUrlListFilters } from '../../hooks';
import { blastThresholdSearchSchema } from './blast-radius-threshold-search';
import { DEFAULT_BLAST_THRESHOLD, normalizeBlastThreshold, parseStoredBlastThreshold, resolveBlastThreshold } from './blast-radius-threshold-utils';

const STORAGE_KEY = 'blast-radius-threshold';

const read = (): ReadonlyArray<PrimaryToPrimaryLinkStrength> => {
  try {
    return parseStoredBlastThreshold(sessionStorage.getItem(STORAGE_KEY)) ?? DEFAULT_BLAST_THRESHOLD;
  } catch {
    return DEFAULT_BLAST_THRESHOLD;
  }
};

let current = read();
const listeners = new Set<() => void>();

/** Held for the browser tab's session, so the threshold a reader set follows them from one asset to the next. */
const storeBlastThreshold = (shown: ReadonlyArray<PrimaryToPrimaryLinkStrength>): void => {
  current = normalizeBlastThreshold(shown);
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // A storage the browser refuses leaves the threshold in memory for the page's life.
  }
  listeners.forEach((listener) => listener());
};

const forgetBlastThreshold = (): void => {
  current = DEFAULT_BLAST_THRESHOLD;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // A storage the browser refuses had nothing to forget.
  }
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * The strengths a blast radius counts and how to change them: the address's `threshold` where it names
 * one, so a shared link shows its sender's count, else the tab's. A change goes to both.
 */
export const useBlastThreshold = (): {
  shown: ReadonlyArray<PrimaryToPrimaryLinkStrength>,
  setShown: (shown: ReadonlyArray<PrimaryToPrimaryLinkStrength>) => void,
  /** Back to the default of the blast radius, leaving neither the address nor the tab holding a choice. */
  resetShown: () => void,
} => {
  const stored = useSyncExternalStore(subscribe, () => current);
  const { filters, setFilters } = useUrlListFilters(blastThresholdSearchSchema);
  return {
    shown: resolveBlastThreshold(filters.threshold, stored),
    setShown: (next) => {
      storeBlastThreshold(next);
      setFilters({ threshold: normalizeBlastThreshold(next) });
    },
    resetShown: () => {
      forgetBlastThreshold();
      setFilters({ threshold: undefined });
    },
  };
};
