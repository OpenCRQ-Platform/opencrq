import { describe, expect, it } from 'vitest';
import type { DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode } from './dependency-graph-utils';
import { canDrawDependencyAt, drawnDependencyEnds, planDrawnDependency, reversedDependency } from './drawn-dependency-utils';

const node = (id: string, type: string): DependencyGraphNode => ({ id, label: id, type, level: 0, asset: null, hiddenProviderCount: 0 });

const edge = (source: string, target: string, kind: DependencyGraphEdge['kind']): DependencyGraphEdge => ({
  id: `${source}-${target}`,
  source,
  target,
  kind,
  roles: null,
});

const model = (links: Array<DependencyGraphEdge> = []): DependencyGraphModel => ({
  nodes: [
    node('billing', 'primary-asset'),
    node('payroll', 'primary-asset'),
    node('server', 'supporting-asset'),
    node('database', 'supporting-asset'),
    node('internet', 'internet'),
    node('fold', 'aggregate'),
  ],
  links,
  hiddenAssetCount: 0,
});

describe('canDrawDependencyAt', () => {
  it('should let a dependency start or end on an asset only', () => {
    expect(model().nodes.filter(canDrawDependencyAt).map((candidate) => candidate.id)).toEqual(['billing', 'payroll', 'server', 'database']);
  });
});

describe('planDrawnDependency', () => {
  it('should read a drag between two supporting assets as the start depending on the end', () => {
    expect(planDrawnDependency(model(), 'server', 'database')).toEqual({
      dependency: { kind: 'support_to_support', dependentAssetId: 'server', providerAssetId: 'database' },
    });
  });

  it('should read a drag between two primary assets as the start depending on the end', () => {
    expect(planDrawnDependency(model(), 'billing', 'payroll')).toEqual({
      dependency: { kind: 'primary_to_primary', dependentAssetId: 'billing', providerAssetId: 'payroll' },
    });
  });

  it('should link a supporting asset to a primary asset as its support, whichever end the drag starts from', () => {
    const supported = { dependency: { kind: 'support_to_primary', primaryAssetId: 'billing', supportingAssetId: 'server' } };
    expect(planDrawnDependency(model(), 'billing', 'server')).toEqual(supported);
    expect(planDrawnDependency(model(), 'server', 'billing')).toEqual(supported);
  });

  it('should refuse a drag back onto its own node', () => {
    expect(planDrawnDependency(model(), 'server', 'server')).toEqual({ refusal: 'same_node' });
  });

  it('should refuse a drag to or from what is not an asset', () => {
    expect(planDrawnDependency(model(), 'server', 'internet')).toEqual({ refusal: 'not_an_asset' });
    expect(planDrawnDependency(model(), 'fold', 'server')).toEqual({ refusal: 'not_an_asset' });
    expect(planDrawnDependency(model(), 'server', 'gone')).toEqual({ refusal: 'not_an_asset' });
  });

  it('should refuse a link the graph already draws, but not the same pair the other way', () => {
    const drawn = model([edge('server', 'database', 'depends_on'), edge('billing', 'payroll', 'primary_dependency'), edge('billing', 'server', 'depends_on')]);
    expect(planDrawnDependency(drawn, 'server', 'database')).toEqual({ refusal: 'already_declared' });
    expect(planDrawnDependency(drawn, 'billing', 'payroll')).toEqual({ refusal: 'already_declared' });
    expect(planDrawnDependency(drawn, 'server', 'billing')).toEqual({ refusal: 'already_declared' });
    expect(planDrawnDependency(drawn, 'database', 'server')).toEqual({
      dependency: { kind: 'support_to_support', dependentAssetId: 'database', providerAssetId: 'server' },
    });
  });
});

describe('reversedDependency', () => {
  it('should swap the ends of a link between two assets of one kind', () => {
    expect(reversedDependency({ kind: 'primary_to_primary', dependentAssetId: 'billing', providerAssetId: 'payroll' }))
      .toEqual({ kind: 'primary_to_primary', dependentAssetId: 'payroll', providerAssetId: 'billing' });
  });

  it('should have no other way for a supporting asset supporting a primary asset', () => {
    expect(reversedDependency({ kind: 'support_to_primary', primaryAssetId: 'billing', supportingAssetId: 'server' })).toBeNull();
  });
});

describe('drawnDependencyEnds', () => {
  it('should hold the dependent as the source and the provider as the target, as the graph links do', () => {
    expect(drawnDependencyEnds({ kind: 'support_to_primary', primaryAssetId: 'billing', supportingAssetId: 'server' }))
      .toEqual({ dependentId: 'billing', providerId: 'server' });
  });
});
