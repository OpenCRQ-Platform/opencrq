import { useSyncExternalStore } from 'react';
import { createGraphOptionStore } from './graph-option-store';

/**
 * Whether a graph drawn by forces is shown in layers instead, held in the browser for a graph whose
 * page does not keep that choice itself, scoped as the graph's other choices are.
 */
const store = createGraphOptionStore('graph-layered', (raw) => raw === 'true', String);

export const setGraphLayered = (layered: boolean, scope?: string): void => store.set(scope, layered);

export const useGraphLayered = (scope?: string): boolean => useSyncExternalStore(store.subscribe, () => store.read(scope));
