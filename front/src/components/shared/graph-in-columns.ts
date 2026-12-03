import { useSyncExternalStore } from 'react';
import { createGraphOptionStore } from './graph-option-store';

/**
 * Columns a reader once chose to hold a graph in, scoped as the graph's other choices are. A graph
 * offering layers moves such a reader to them and forgets the choice, which no graph offers.
 */
const store = createGraphOptionStore('graph-left-to-right', (raw) => raw === 'true', String);

export const useKeptInColumns = (scope?: string): boolean => useSyncExternalStore(store.subscribe, () => store.read(scope));

export const forgetInColumns = (scope?: string): void => store.set(scope, false);
