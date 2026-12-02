import type { GraphPayload } from '@app/module/client';
import type { DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode } from './dependency-graph-utils';
import { resolveEntity } from '../../components/shared/graph-entity-types';
import { graphLinkType } from '../../components/shared/graph-link-types';

/**
 * The model with the nodes and links a graph endpoint answers. A link runs from the dependent to
 * the provider, the way the model reads it, whichever end its type names as the dependent; a link
 * whose two ends are not both drawn is left out, and so is a node no kept link reaches. A node lands
 * one column past the dependent it hangs from, or one before the provider. Returns `model` itself
 * when the payload adds nothing.
 */
export const addGraphPayload = (model: DependencyGraphModel | null, payload: GraphPayload | undefined): DependencyGraphModel | null => {
  if (model === null || payload === undefined || payload.nodes.length === 0) {
    return model;
  }
  const levelOf = new Map(model.nodes.map((node) => [node.id, node.level]));
  const added = new Map(payload.nodes.filter((node) => !levelOf.has(node.id)).map((node) => [node.id, node]));
  const links: Array<DependencyGraphEdge> = [];
  const placed = new Map<string, number>();
  for (const link of payload.links) {
    const flipped = graphLinkType(link.type)?.dependentEnd === 'target';
    const source = flipped ? link.target : link.source;
    const target = flipped ? link.source : link.target;
    const sourceLevel = levelOf.get(source);
    const targetLevel = levelOf.get(target);
    if (sourceLevel !== undefined && added.has(target)) {
      placed.set(target, Math.max(placed.get(target) ?? 0, sourceLevel + 1));
    } else if (targetLevel !== undefined && added.has(source)) {
      placed.set(source, Math.min(placed.get(source) ?? targetLevel, Math.max(0, targetLevel - 1)));
    } else if (sourceLevel === undefined || targetLevel === undefined) {
      continue;
    }
    links.push({ id: link.id, source, target, kind: link.type, roles: null });
  }
  const nodes = [...placed].flatMap(([id, level]): Array<DependencyGraphNode> => {
    const node = added.get(id);
    return node === undefined
      ? []
      : [{ id, label: resolveEntity(node)?.name ?? id, type: node.type, data: node.data, level, asset: null, hiddenProviderCount: 0 }];
  });
  return links.length === 0 ? model : { ...model, nodes: [...model.nodes, ...nodes], links: [...model.links, ...links] };
};
