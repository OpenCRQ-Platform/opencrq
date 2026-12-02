import { describe, expect, it } from 'vitest';
import type { GraphRequirement, GraphRiskScenario } from '../risk-scenarios/graph/scenario-graph-utils';
import type { DependencyGraphModel, DependencyGraphNode } from './dependency-graph-utils';
import { focusReach } from '../../components/shared/column-graph-focus-hops-utils';
import { addScenarioLayer, fadedScenarioIds } from './dependency-graph-scenario-utils';
import { drawnEdges, isDeletableLink, nodeNeighbours } from './dependency-graph-utils';
import { fadedTypeIds, legendTypes, linkKindCounts } from './dependency-graph-legend-utils';

const node = (id: string, type: string, level: number): DependencyGraphNode => ({
  id, label: id, type, level, asset: null, hiddenProviderCount: 0,
});

const MODEL: DependencyGraphModel = {
  nodes: [node('billing', 'primary-asset', 0), node('payments', 'primary-asset', 1), node('hosting', 'supporting-asset', 2)],
  links: [{ id: 'l1', source: 'billing', target: 'hosting', kind: 'depends_on', roles: null }],
  hiddenAssetCount: 0,
};

const scenario = (id: string, primaryAssetIds: Array<string>): GraphRiskScenario => ({
  id,
  name: id,
  attackOutcome: { id: 'outcome', name: 'Service disruption' },
  reachedCriteria: ['availability'],
  primaryAssetIds,
  brokenRequirementIds: ['uptime'],
  annualLoss: null,
});

describe('addScenarioLayer', () => {
  it('should leave the model itself when no layer is given or no scenario touches the drawing', () => {
    expect(addScenarioLayer(MODEL, undefined)).toBe(MODEL);
    expect(addScenarioLayer(MODEL, [scenario('elsewhere', ['unseen'])])).toBe(MODEL);
    expect(addScenarioLayer(null, [scenario('outage', ['billing'])])).toBeNull();
  });

  it('should add one node per scenario past the last column, linked to the drawn primary assets it targets', () => {
    const layered = addScenarioLayer(MODEL, [scenario('outage', ['billing', 'unseen', 'payments'])]);

    expect(layered?.nodes.find((candidate) => candidate.id === 'outage')).toMatchObject({ type: 'risk-scenario', level: 3, label: 'outage' });
    expect(layered?.links.filter((link) => link.kind === 'scenario_target')).toEqual([
      { id: 'outage:hits:billing', source: 'billing', target: 'outage', kind: 'scenario_target', roles: null },
      { id: 'outage:hits:payments', source: 'payments', target: 'outage', kind: 'scenario_target', roles: null },
    ]);
  });

  it('should not draw a scenario for a supporting asset, nor add the asset to the drawing', () => {
    const layered = addScenarioLayer(MODEL, [scenario('hosting-only', ['hosting'])]);

    expect(layered).toBe(MODEL);
  });

  it('should keep the layer out of what a node reads of its neighbours and out of the links a reader can delete', () => {
    const layered = addScenarioLayer(MODEL, [scenario('outage', ['billing'])]);
    if (layered === null) {
      throw new Error('expected a layered model');
    }

    expect(nodeNeighbours(layered, 'billing').providers.map((provider) => provider.id)).toEqual(['hosting']);
    expect(drawnEdges(layered).flatMap((edge) => edge.links).filter(isDeletableLink).map((link) => link.id)).toEqual(['l1']);
  });

  it('should count the scenario as a type and its links as a kind in the legend', () => {
    const layered = addScenarioLayer(MODEL, [scenario('outage', ['billing', 'payments']), scenario('leak', ['billing'])]);
    if (layered === null) {
      throw new Error('expected a layered model');
    }

    expect(legendTypes(layered).find((type) => type.key === 'risk-scenario')?.count).toBe(2);
    expect(linkKindCounts(layered).find((entry) => entry.key.by === 'scenario')?.count).toBe(3);
    expect(fadedTypeIds(layered, new Set(['risk-scenario']))).toEqual(new Set(['outage', 'leak', 'outage:hits:billing', 'outage:hits:payments', 'leak:hits:billing']));
  });
});

describe('fadedScenarioIds', () => {
  const layered = addScenarioLayer(MODEL, [scenario('outage', ['billing', 'payments']), scenario('leak', ['billing'])]);

  it('should fade nothing while nothing is faded', () => {
    expect(fadedScenarioIds(layered, undefined).size).toBe(0);
    expect(fadedScenarioIds(layered, new Set()).size).toBe(0);
  });

  it('should fade a link with its faded asset and a scenario once every asset it targets is faded', () => {
    expect(fadedScenarioIds(layered, new Set(['payments']))).toEqual(new Set(['outage:hits:payments']));
    expect(fadedScenarioIds(layered, new Set(['billing']))).toEqual(new Set(['leak', 'outage:hits:billing', 'leak:hits:billing']));
    expect(fadedScenarioIds(layered, new Set(['billing', 'payments']))).toEqual(new Set([
      'outage', 'leak', 'outage:hits:billing', 'outage:hits:payments', 'leak:hits:billing',
    ]));
  });
});

describe('addScenarioLayer with requirements', () => {
  const UPTIME: GraphRequirement = { id: 'uptime', name: 'Uptime', interestedParties: [{ id: 'customers', name: 'Customers' }] };
  const UNBROKEN: GraphRequirement = { id: 'privacy', name: 'Privacy', interestedParties: [{ id: 'regulator', name: 'Regulator' }] };

  it('should draw each requirement a drawn scenario breaks once, linked from the requirement to the scenario', () => {
    const layered = addScenarioLayer(MODEL, [scenario('outage', ['billing']), scenario('leak', ['billing'])], [UPTIME, UNBROKEN]);

    expect(layered?.nodes.filter((candidate) => candidate.type === 'requirement')).toEqual([
      { id: 'uptime', label: 'Uptime', type: 'requirement', data: UPTIME, level: 4, asset: null, hiddenProviderCount: 0, requirement: UPTIME },
    ]);
    expect(layered?.links.filter((link) => link.kind === 'scenario_break')).toEqual([
      { id: 'outage:breaks:uptime', source: 'uptime', target: 'outage', kind: 'scenario_break', roles: null },
      { id: 'leak:breaks:uptime', source: 'uptime', target: 'leak', kind: 'scenario_break', roles: null },
    ]);
  });

  it('should draw no requirement without a scenario, nor one no listed requirement matches', () => {
    expect(addScenarioLayer(MODEL, [scenario('elsewhere', ['unseen'])], [UPTIME])).toBe(MODEL);
    const layered = addScenarioLayer(MODEL, [scenario('outage', ['billing'])], [UNBROKEN]);
    expect(layered?.nodes.some((candidate) => candidate.type === 'requirement')).toBe(false);
  });

  it('should keep a requirement read only: not a neighbour, nor a link a reader can delete, and counted in the legend', () => {
    const layered = addScenarioLayer(MODEL, [scenario('outage', ['billing'])], [UPTIME]);
    if (layered === null) {
      throw new Error('expected a layered model');
    }

    expect(nodeNeighbours(layered, 'uptime')).toEqual({ providers: [], dependents: [] });
    expect(drawnEdges(layered).flatMap((edge) => edge.links).filter(isDeletableLink).map((link) => link.id)).toEqual(['l1']);
    expect(legendTypes(layered).find((type) => type.key === 'requirement')?.count).toBe(1);
    expect(linkKindCounts(layered).find((entry) => entry.key.by === 'break')?.count).toBe(1);
  });

  it('should keep the requirement at the first hop of a focus on the scenario, whatever else the hops hide', () => {
    const layered = addScenarioLayer(MODEL, [scenario('outage', ['billing'])], [UPTIME]);
    if (layered === null) {
      throw new Error('expected a layered model');
    }
    const ends = layered.links.map(({ source, target }) => ({ source, target }));

    const first = focusReach(layered.nodes.map((candidate) => candidate.id), ends, ['outage'], 1);
    expect([...first.within].sort()).toEqual(['billing', 'outage', 'uptime']);
    const second = focusReach(layered.nodes.map((candidate) => candidate.id), ends, ['outage'], 2);
    expect(second.within.has('hosting')).toBe(true);
  });

  it('should fade a requirement and its links once every scenario breaking it has faded', () => {
    const layered = addScenarioLayer(MODEL, [scenario('outage', ['billing']), scenario('leak', ['payments'])], [UPTIME]);

    expect(fadedScenarioIds(layered, new Set(['billing']))).toEqual(new Set(['outage', 'outage:hits:billing', 'outage:breaks:uptime']));
    expect(fadedScenarioIds(layered, new Set(['billing', 'payments']))).toEqual(new Set([
      'outage', 'leak', 'uptime', 'outage:hits:billing', 'leak:hits:payments', 'outage:breaks:uptime', 'leak:breaks:uptime',
    ]));
  });
});
