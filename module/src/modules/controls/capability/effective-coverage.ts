import type { CapabilityFunction, ControlLinkEffect, EffectiveEdgeSource, EffectiveEdgeState, TechniqueOverrideKind } from './constants';

/** A catalogue recommendation: one row of `control_capability_edges`, with the function it is read as. */
export interface CatalogueEdgeInput {
  capabilityId: string,
  techniqueId: string,
  effect: ControlLinkEffect,
  function: CapabilityFunction,
}

/** One tenant overlay row on (control, technique, effect): an addition or a removal. */
export interface TechniqueOverrideInput {
  capabilityId: string,
  techniqueId: string,
  kind: TechniqueOverrideKind,
  effect: ControlLinkEffect,
  function: CapabilityFunction | null,
}

export interface EffectiveEffect {
  effect: ControlLinkEffect,
  state: EffectiveEdgeState,
}

/**
 * One resolved coverage edge per (control, technique, function), however many effects read that
 * function, so two of them count once. `removed` rows stay in the list so the control keeps showing
 * what the catalogue recommends and what the tenant took out; they are not part of the scored set
 * (see {@link isScoredEdge}). `effects` are the links behind the edge.
 */
export interface EffectiveEdge {
  capabilityId: string,
  techniqueId: string,
  function: CapabilityFunction,
  source: EffectiveEdgeSource,
  state: EffectiveEdgeState,
  effects: Array<EffectiveEffect>,
}

const key = (capabilityId: string, techniqueId: string, discriminant: string): string =>
  `${capabilityId}:${techniqueId}:${discriminant}`;

/**
 * Effective coverage = catalogue edges − tenant removals + tenant additions. Every consumer
 * resolves coverage here, so the catalogue and the tenant's edits are never combined twice.
 *
 * An override names one effect. A function stays recommended while one catalogue effect reading it
 * is kept, so removing a technique from prevention leaves its detection untouched. An addition
 * contributes its effect, and only where no kept catalogue effect already reads its function does it
 * make the edge `added`; where the catalogue links that same effect, the catalogue wins, so a
 * catalogue update that starts recommending an added technique never yields a duplicate.
 */
export const resolveEffectiveEdges = (
  catalogueEdges: ReadonlyArray<CatalogueEdgeInput>,
  overrides: ReadonlyArray<TechniqueOverrideInput>,
): Array<EffectiveEdge> => {
  const removedEffects = new Set(
    overrides.filter((o) => o.kind === 'removed').map((o) => key(o.capabilityId, o.techniqueId, o.effect)),
  );

  const resolved = new Map<string, EffectiveEdge>();
  const linked = new Set<string>();
  const edgeOf = (capabilityId: string, techniqueId: string, fn: CapabilityFunction): EffectiveEdge => {
    const edgeKey = key(capabilityId, techniqueId, fn);
    const existing = resolved.get(edgeKey);
    if (existing !== undefined) {
      return existing;
    }
    const edge: EffectiveEdge = { capabilityId, techniqueId, function: fn, source: 'catalogue', state: 'removed', effects: [] };
    resolved.set(edgeKey, edge);
    return edge;
  };

  for (const catalogueEdge of catalogueEdges) {
    const linkKey = key(catalogueEdge.capabilityId, catalogueEdge.techniqueId, catalogueEdge.effect);
    if (linked.has(linkKey)) {
      continue;
    }
    linked.add(linkKey);
    const edge = edgeOf(catalogueEdge.capabilityId, catalogueEdge.techniqueId, catalogueEdge.function);
    const state = removedEffects.has(linkKey) ? 'removed' : 'recommended';
    edge.effects.push({ effect: catalogueEdge.effect, state });
    if (state === 'recommended') {
      edge.state = 'recommended';
    }
  }

  for (const override of overrides) {
    const linkKey = key(override.capabilityId, override.techniqueId, override.effect);
    if (override.kind !== 'added' || override.function === null || linked.has(linkKey)) {
      continue;
    }
    linked.add(linkKey);
    const isNew = !resolved.has(key(override.capabilityId, override.techniqueId, override.function));
    const edge = edgeOf(override.capabilityId, override.techniqueId, override.function);
    edge.effects.push({ effect: override.effect, state: 'added' });
    if (isNew || edge.state === 'removed') {
      edge.state = 'added';
      edge.source = 'tenant';
    }
  }

  return [...resolved.values()];
};

/** The subset the engine scores: everything the tenant has not removed. */
export const isScoredEdge = (edge: Pick<EffectiveEdge, 'state'>): boolean => edge.state !== 'removed';

/**
 * A scored edge outranks a removed one whatever its grain, and the direct grain breaks the tie.
 * Scoring first is what keeps the survivor the edge the engine scores: a tenant removing a
 * recommendation at the sub-technique grain does not take away the one its parent still carries.
 */
const edgeRank = (edge: EffectiveEdge, techniqueId: string): number =>
  (isScoredEdge(edge) ? 2 : 0) + (edge.techniqueId === techniqueId ? 1 : 0);

/**
 * Collapses edges resolved over a sub-technique and its parent onto one per (control, function),
 * keeping the one the engine's parent fallback scores for that sub-technique.
 */
export const preferDirectEdges = (
  edges: ReadonlyArray<EffectiveEdge>,
  techniqueId: string,
): Array<EffectiveEdge> => {
  const kept = new Map<string, EffectiveEdge>();
  for (const edge of edges) {
    const behaviour = `${edge.capabilityId}:${edge.function}`;
    const current = kept.get(behaviour);
    if (current === undefined || edgeRank(edge, techniqueId) > edgeRank(current, techniqueId)) {
      kept.set(behaviour, edge);
    }
  }
  return [...kept.values()];
};
