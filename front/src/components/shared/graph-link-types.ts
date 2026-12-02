import type { GraphScale, GraphScaleStep } from './graph-entity-types';

/** What a graph hands the registry for a link: its kind, and the payload its adapter read. */
export interface GraphEntityLink {
  id: string,
  type: string,
  source: string,
  target: string,
  data: unknown,
}

export interface GraphLinkType<TData = unknown> {
  /** Also the `type` of the links of this kind. */
  key: string,
  /** In the legend and the Filters menu. */
  label: () => string,
  /** Written along the link, `null` for nothing. */
  text?: (data: TData) => string | null,
  /** Computed rather than recorded, so drawn dashed. */
  derived?: boolean,
  /** The link said as a sentence from its two ends' names, which the link panel opens on. */
  reads?: (source: string, target: string) => string,
  /**
   * The end that suffers when the other one fails, which a graph of dependencies lays out on the
   * dependent side and points the arrow at: `source` when left out.
   */
  dependentEnd?: 'source' | 'target',
  /** What the reader may have the link's colour carry; neutral when none is chosen. */
  colorBy?: ReadonlyArray<GraphScale<TData>>,
}

const linkTypes = new Map<string, GraphLinkType>();

/** Registering a key again replaces its type; returns the function that removes it. */
export const registerGraphLinkType = <TData>(type: GraphLinkType<TData>): (() => void) => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a type is only ever looked up by its own links' `type`, so the data it is handed is its own.
  const stored = type as unknown as GraphLinkType;
  linkTypes.set(type.key, stored);
  return () => {
    if (linkTypes.get(type.key) === stored) {
      linkTypes.delete(type.key);
    }
  };
};

export const graphLinkType = (key: string): GraphLinkType | undefined => linkTypes.get(key);

/** The step of `scale` the link stands on, where its type declares that scale. */
export const linkScaleStep = (link: Pick<GraphEntityLink, 'type' | 'data'>, scaleId: string): GraphScaleStep | null => {
  const scale = graphLinkType(link.type)?.colorBy?.find((candidate) => candidate.id === scaleId);
  const value = scale?.valueOf(link.data) ?? null;
  return value === null ? null : scale?.steps().find((step) => step.value === value) ?? null;
};
