import type { DependencyGraphModel, DependencyGraphNode } from './dependency-graph-utils';
import { PRIMARY_ASSET_TYPE, SUPPORTING_ASSET_TYPE } from './asset-entity-types';

/**
 * A dependency drawn on a graph, from the dependent to what it depends on. A supporting asset and a
 * primary asset are only ever linked one way, the supporting asset supporting the primary one,
 * whichever end the gesture starts from.
 */
export type DrawnDependency =
  | { kind: 'support_to_primary', primaryAssetId: string, supportingAssetId: string }
  | { kind: 'support_to_support', dependentAssetId: string, providerAssetId: string }
  | { kind: 'primary_to_primary', dependentAssetId: string, providerAssetId: string };

export type DrawnDependencyRefusal = 'same_node' | 'not_an_asset' | 'already_declared';

export type DrawnDependencyPlan = { dependency: DrawnDependency } | { refusal: DrawnDependencyRefusal };

/** The nodes a dependency can start or end on: an asset, never the internet, a fold or a group. */
export const canDrawDependencyAt = (node: Pick<DependencyGraphNode, 'type'>): boolean => node.type === PRIMARY_ASSET_TYPE || node.type === SUPPORTING_ASSET_TYPE;

const dependencyBetween = (dependent: DependencyGraphNode, provider: DependencyGraphNode): DrawnDependency => {
  if (dependent.type === PRIMARY_ASSET_TYPE && provider.type === PRIMARY_ASSET_TYPE) {
    return { kind: 'primary_to_primary', dependentAssetId: dependent.id, providerAssetId: provider.id };
  }
  if (dependent.type === PRIMARY_ASSET_TYPE) {
    return { kind: 'support_to_primary', primaryAssetId: dependent.id, supportingAssetId: provider.id };
  }
  if (provider.type === PRIMARY_ASSET_TYPE) {
    return { kind: 'support_to_primary', primaryAssetId: provider.id, supportingAssetId: dependent.id };
  }
  return { kind: 'support_to_support', dependentAssetId: dependent.id, providerAssetId: provider.id };
};

/** The ends as the graph's links hold them: the dependent as the source, the provider as the target. */
export const drawnDependencyEnds = (dependency: DrawnDependency): { dependentId: string, providerId: string } => (
  dependency.kind === 'support_to_primary'
    ? { dependentId: dependency.primaryAssetId, providerId: dependency.supportingAssetId }
    : { dependentId: dependency.dependentAssetId, providerId: dependency.providerAssetId }
);

/** Whether the graph draws this very link, in this direction. */
export const isDependencyDrawn = (model: DependencyGraphModel, dependency: DrawnDependency): boolean => {
  const { dependentId, providerId } = drawnDependencyEnds(dependency);
  const kind = dependency.kind === 'primary_to_primary' ? 'primary_dependency' : 'depends_on';
  return model.links.some((link) => link.kind === kind && link.source === dependentId && link.target === providerId);
};

/**
 * What a drag from `fromId` to `toId` declares, the start depending on the end, or why it declares
 * nothing. The server checks again and is the authority: a link it already holds out of the drawing
 * is skipped there, and a primary asset of another risk scope is refused.
 */
export const planDrawnDependency = (model: DependencyGraphModel, fromId: string, toId: string): DrawnDependencyPlan => {
  if (fromId === toId) {
    return { refusal: 'same_node' };
  }
  const from = model.nodes.find((node) => node.id === fromId);
  const to = model.nodes.find((node) => node.id === toId);
  if (from === undefined || to === undefined || !canDrawDependencyAt(from) || !canDrawDependencyAt(to)) {
    return { refusal: 'not_an_asset' };
  }
  const dependency = dependencyBetween(from, to);
  return isDependencyDrawn(model, dependency) ? { refusal: 'already_declared' } : { dependency };
};

/** The same dependency read the other way, `null` where only one way exists. */
export const reversedDependency = (dependency: DrawnDependency): DrawnDependency | null => {
  switch (dependency.kind) {
    case 'support_to_primary':
      return null;
    case 'support_to_support':
    case 'primary_to_primary':
      return { ...dependency, dependentAssetId: dependency.providerAssetId, providerAssetId: dependency.dependentAssetId };
  }
};
