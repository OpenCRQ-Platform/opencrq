/**
 * A reader's choice kept in the browser, one per `scope`: a graph with no scope shares the
 * browser-wide choice with every other such graph, and a scoped graph keeps its own, so that two
 * graphs of one page never change each other's.
 */
export interface GraphOptionStore<T> {
  subscribe: (listener: () => void) => () => void,
  read: (scope: string | undefined) => T,
  set: (scope: string | undefined, value: T) => void,
}

export const createGraphOptionStore = <T>(
  storageKey: string,
  parse: (raw: string | null) => T,
  serialize: (value: T) => string,
): GraphOptionStore<T> => {
  const keyOf = (scope: string | undefined): string => (scope === undefined ? storageKey : `${storageKey}:${scope}`);
  // Boxed, since a value may itself be `undefined` (no choice made yet) and still be known.
  const values = new Map<string, { value: T }>();
  const listeners = new Set<() => void>();
  const read = (key: string): T => {
    const known = values.get(key);
    if (known !== undefined) {
      return known.value;
    }
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      // A storage the browser refuses reads as no choice made.
    }
    const parsed = { value: parse(raw) };
    values.set(key, parsed);
    return parsed.value;
  };
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return {
    subscribe,
    read: (scope) => read(keyOf(scope)),
    set: (scope, value) => {
      const key = keyOf(scope);
      values.set(key, { value });
      try {
        localStorage.setItem(key, serialize(value));
      } catch {
        // A storage the browser refuses leaves the choice in memory for the page's life.
      }
      listeners.forEach((listener) => listener());
    },
  };
};
