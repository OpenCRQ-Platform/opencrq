import { useSyncExternalStore } from 'react';
import { createGraphOptionStore } from './graph-option-store';

/**
 * What the reader has a link's colour, a node's size and a node's weight in the forces carry, each the
 * id of a scale a link type or an entity type declares: `null` for neutral links, uniform nodes and
 * even weights. A weight of `SAME_AS_NODE_SIZE` follows whatever the size carries.
 */
export interface GraphReading {
  linkColor: string | null,
  nodeSize: string | null,
  nodeWeight: string | null,
}

export const SAME_AS_NODE_SIZE = 'same-as-node-size';

/** The scale the forces weigh the nodes by, `null` for even weights. */
export const weightScaleOf = (reading: GraphReading): string | null => (reading.nodeWeight === SAME_AS_NODE_SIZE ? reading.nodeSize : reading.nodeWeight);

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
      const nodeWeight: unknown = Reflect.get(parsed, 'nodeWeight');
      return {
        ...(isScaleId(linkColor) ? { linkColor } : {}),
        ...(isScaleId(nodeSize) ? { nodeSize } : {}),
        ...(isScaleId(nodeWeight) ? { nodeWeight } : {}),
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
  nodeWeight: stored?.nodeWeight === undefined ? defaults.nodeWeight : stored.nodeWeight,
});

export const NEUTRAL_READING: GraphReading = { linkColor: null, nodeSize: null, nodeWeight: null };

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
