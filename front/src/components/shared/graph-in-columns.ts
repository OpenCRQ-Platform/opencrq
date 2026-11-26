import { useSyncExternalStore } from 'react';
import { createGraphOptionStore } from './graph-option-store';

/**
 * Held in the browser, so the arrangement a reader chose follows them from one graph to the next and
 * comes back on their return; a scoped graph keeps a choice of its own. Unlike the names here, the key
 * stays: a new one would drop the choice open sessions already stored.
 */
const store = createGraphOptionStore('graph-left-to-right', (raw) => raw !== 'false', String);

export const setGraphInColumns = (inColumns: boolean, scope?: string): void => store.set(scope, inColumns);

export const useGraphInColumns = (scope?: string): boolean => useSyncExternalStore(store.subscribe, () => store.read(scope));
