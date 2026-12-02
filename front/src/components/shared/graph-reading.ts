import { useSyncExternalStore } from 'react';
import { createGraphOptionStore } from './graph-option-store';

/**
 * What the reader has a link's colour and a node's size carry, each the id of a scale a link type or
 * an entity type declares: `null` for neutral links and uniform nodes.
 */
export interface GraphReading {
  linkColor: string | null,
  nodeSize: string | null,
}

type StoredReading = Partial<GraphReading> | undefined;

const isScaleId = (value: unknown): value is string | null => value === null || typeof value === 'string';

const readingStore = createGraphOptionStore<StoredReading>(
  'opencrq:graph-reading',
  (raw) => {
    if (raw === null) {
      return undefined;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null) {
        return undefined;
      }
      const linkColor: unknown = Reflect.get(parsed, 'linkColor');
      const nodeSize: unknown = Reflect.get(parsed, 'nodeSize');
      return {
        ...(isScaleId(linkColor) ? { linkColor } : {}),
        ...(isScaleId(nodeSize) ? { nodeSize } : {}),
      };
    } catch {
      return undefined;
    }
  },
  (value) => JSON.stringify(value ?? {}),
);

/** A setting the reader never touched in a view takes the default of the place showing the graph. */
export const readingOf = (stored: StoredReading, defaults: GraphReading): GraphReading => ({
  linkColor: stored?.linkColor === undefined ? defaults.linkColor : stored.linkColor,
  nodeSize: stored?.nodeSize === undefined ? defaults.nodeSize : stored.nodeSize,
});

export const NEUTRAL_READING: GraphReading = { linkColor: null, nodeSize: null };

/** Kept per `view`, the name a graph keeps its state as; every unnamed graph shares one. */
export const useGraphReading = (view: string | undefined, defaults: GraphReading = NEUTRAL_READING): {
  reading: GraphReading,
  set: (change: Partial<GraphReading>) => void,
} => {
  const stored = useSyncExternalStore(readingStore.subscribe, () => readingStore.read(view), () => readingStore.read(view));
  return {
    reading: readingOf(stored, defaults),
    set: (change) => readingStore.set(view, { ...stored, ...change }),
  };
};
