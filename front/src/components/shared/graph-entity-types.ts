import type { ReactNode } from 'react';
import type { GlyphPrimitive } from './column-graph-paint';
import type { AnyIconName } from '../ui/gap-icon';

/**
 * A colour a type, a ring or a scale is drawn in: a literal colour, a design token read from the
 * document with the colour it falls back to, or one of either per theme.
 */
export type GraphColor = string | { property: string, fallback: string } | { light: GraphColor, dark: GraphColor };

export type GraphNodeShape = 'disc' | 'square' | 'diamond';

/** What tells an entity's type at a glance, the same on every graph. */
export interface GraphLook {
  shape: GraphNodeShape,
  /** In the DOM: the hover card, the legend, the panel. */
  icon: AnyIconName,
  /** The same glyph on the canvas, which cannot draw a React element. */
  glyph: ReadonlyArray<GlyphPrimitive>,
  color: GraphColor,
}

export interface GraphScaleStep {
  value: string,
  label: string,
  color?: GraphColor,
  /** Times the shape's own size, for a scale a node's size may carry. */
  size?: number,
  dashed?: boolean,
}

/**
 * An attribute read as one of ordered steps: the ring of a type, or a parameter the reader may have a
 * link's colour or a node's size carry. `null` reads as no step, drawn as the type alone.
 */
export interface GraphScale<TData> {
  id: string,
  label: () => string,
  valueOf: (data: TData) => string | null,
  /** Most significant first, the order the legend lists them in. */
  steps: () => ReadonlyArray<GraphScaleStep>,
}

/** An attribute the reader filters on, one section of the Filters menu: an option left unchecked fades its bearers. */
export interface GraphFacet<TData> {
  id: string,
  label: () => string,
  valueOf: (data: TData) => string,
  options: () => ReadonlyArray<{ value: string, label: string }>,
}

export interface GraphFact {
  label: string,
  value: ReactNode,
}

/** A finer type an entity's data picks, such as a supporting asset's category: counted and grouped apart in the legend. */
export interface GraphSubtype {
  key: string,
  label: string,
  look: Partial<GraphLook>,
}

export interface GraphEntityType<TData = unknown> {
  /** Also the `type` of the nodes standing for one, such as `primary-asset`. */
  key: string,
  label: () => string,
  /** "3 primary assets". */
  countLabel: (count: number) => string,
  look: GraphLook,
  subtype?: (data: TData) => GraphSubtype,
  text: (data: TData) => { name: string, subtitle?: string },
  /** The one attribute drawn around the node. A type may have none. */
  ring?: GraphScale<TData>,
  facts: (data: TData) => ReadonlyArray<GraphFact>,
  facets?: ReadonlyArray<GraphFacet<TData>>,
  /** What the reader may have the node's size carry; uniform when none is chosen. */
  sizeBy?: ReadonlyArray<GraphScale<TData>>,
}

/** What a graph hands the registries: the payload of an endpoint once its adapter has read it. */
export interface GraphEntityNode {
  id: string,
  type: string,
  data: unknown,
}

const entityTypes = new Map<string, GraphEntityType>();

/**
 * Registering a key again replaces its type; returns the function that removes it. A type is read
 * at paint time and never subscribed to, so it is registered before the first graph renders.
 */
export const registerGraphEntityType = <TData>(type: GraphEntityType<TData>): (() => void) => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a type is only ever looked up by its own nodes' `type`, so the data it is handed is its own.
  const stored = type as unknown as GraphEntityType;
  entityTypes.set(type.key, stored);
  return () => {
    if (entityTypes.get(type.key) === stored) {
      entityTypes.delete(type.key);
    }
  };
};

export const graphEntityType = (key: string): GraphEntityType | undefined => entityTypes.get(key);

export interface ResolvedEntity {
  type: GraphEntityType,
  look: GraphLook,
  subtype: GraphSubtype | null,
  name: string,
  subtitle: string,
  /** The step of the type's ring the data stands on, `null` without a ring or a value. */
  ring: GraphScaleStep | null,
}

const stepOf = <TData>(scale: GraphScale<TData>, data: TData): GraphScaleStep | null => {
  const value = scale.valueOf(data);
  return value === null ? null : scale.steps().find((step) => step.value === value) ?? null;
};

/** A node as the registries read it: its type, and its data where it has some. */
type TypedNode = Pick<GraphEntityNode, 'type'> & { data?: unknown };

/** `null` for a type no feature registered, which a graph then leaves to its engine. */
export const resolveEntity = (node: TypedNode): ResolvedEntity | null => {
  const type = graphEntityType(node.type);
  if (type === undefined || node.data === undefined) {
    return null;
  }
  const subtype = type.subtype?.(node.data) ?? null;
  const text = type.text(node.data);
  return {
    type,
    look: subtype === null ? type.look : { ...type.look, ...subtype.look },
    subtype,
    name: text.name,
    subtitle: text.subtitle ?? subtype?.label ?? type.label(),
    ring: type.ring === undefined ? null : stepOf(type.ring, node.data),
  };
};

/**
 * Where a step sits among `count` steps listed most significant first, from 0 for the last to 1 for
 * the first, evenly between; a step off the scale (`index` below 0) weighs like the last.
 */
export const stepWeight = (index: number, count: number): number => {
  if (index < 0 || count === 0) {
    return 0;
  }
  return count === 1 ? 1 : (count - 1 - index) / (count - 1);
};

/** How much the node weighs on the size scale `scaleId` of its type, from 0 to 1: 0 for no step or no such scale. */
export const entityWeight = (node: TypedNode, scaleId: string): number => {
  const scale = graphEntityType(node.type)?.sizeBy?.find((candidate) => candidate.id === scaleId);
  if (scale === undefined) {
    return 0;
  }
  const value = node.data === undefined ? null : scale.valueOf(node.data);
  const steps = scale.steps();
  return value === null ? 0 : stepWeight(steps.findIndex((step) => step.value === value), steps.length);
};

/** The step of `scale` the node stands on, where its type declares that scale. */
export const entityScaleStep = (node: TypedNode, scaleId: string): GraphScaleStep | null => {
  const scale = graphEntityType(node.type)?.sizeBy?.find((candidate) => candidate.id === scaleId);
  return scale === undefined ? null : stepOf(scale, node.data);
};
