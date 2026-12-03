import { describe, expect, it } from 'vitest';
import type { GraphRiskScenario } from '../risk-scenarios/graph/scenario-graph-utils';
import type { GraphRequirement, GraphRequirementAsset } from './requirements-graph-utils';
import { assetNodeId, brokenFadedIds, buildInterestedPartiesGraph, buildRequirementsGraph, buildRiskScenariosGraph, criterionCounts, filterByCriteria, partyNodeId, requirementNodeId, requirementsGraphFocus, requirementsLinkKindCounts, requirementsLinkKindFadedIds, resourceNodeId, scenarioNodeId, withOwingParties } from './requirements-graph-utils';

const personalData = { id: 'cat-personal', code: 'personal-data', name: 'Personal data' };
const services = { id: 'cat-services', code: 'services', name: 'Services' };

const asset = (id: string, categoryIds: Array<string>, confidentiality: GraphRequirementAsset['confidentiality'] = null): GraphRequirementAsset => ({
  id,
  name: id,
  businessFunction: null,
  availability: null,
  integrity: null,
  confidentiality,
  traceability: null,
  businessValueCategories: categoryIds.map((categoryId) => ({ id: categoryId })),
});

const requirement = (id: string, values: Partial<GraphRequirement>): GraphRequirement => ({
  id,
  name: id,
  interestedParties: [{ id: 'party', name: 'Party' }],
  description: null,
  protectsConfidentiality: false,
  protectsIntegrity: false,
  protectsAvailability: false,
  primaryAssets: [],
  businessValueCategories: [],
  lossDrivers: [],
  ...values,
});

const assets = [
  asset('accounts', [personalData.id], 'very_high'),
  asset('payroll', [personalData.id]),
  asset('ledger', []),
  asset('untargeted', []),
];
const gdpr = requirement('gdpr', { protectsConfidentiality: true, businessValueCategories: [personalData] });
const closing = requirement('closing', { protectsAvailability: true, primaryAssets: [{ id: 'ledger', name: 'ledger' }] });
const model = buildRequirementsGraph([gdpr, closing], assets, new Map([['gdpr', [{ id: 'scenario', name: 'Breach' }]]]));

describe('buildRequirementsGraph', () => {
  it('should draw requirements, resources and primary assets in three columns', () => {
    expect(model.nodes.map((node) => [node.id, node.level])).toEqual([
      [requirementNodeId('gdpr'), 0],
      [requirementNodeId('closing'), 0],
      [resourceNodeId(personalData.id), 1],
      [assetNodeId('accounts'), 2],
      [assetNodeId('payroll'), 2],
      [assetNodeId('ledger'), 2],
    ]);
  });

  it('should link a requirement to its direct targets and its resources, and a resource to every asset carrying it', () => {
    expect(model.edges.map((edge) => [edge.source, edge.target])).toEqual([
      [requirementNodeId('gdpr'), resourceNodeId(personalData.id)],
      [requirementNodeId('closing'), assetNodeId('ledger')],
      [resourceNodeId(personalData.id), assetNodeId('accounts')],
      [resourceNodeId(personalData.id), assetNodeId('payroll')],
    ]);
  });

  it('should draw a resource once, whatever the number of requirements targeting it', () => {
    const second = requirement('second', { protectsIntegrity: true, businessValueCategories: [personalData] });
    const both = buildRequirementsGraph([gdpr, second], assets, new Map());
    expect(both.nodes.filter((node) => node.kind === 'resource')).toHaveLength(1);
    expect(both.edges.filter((edge) => edge.source === resourceNodeId(personalData.id))).toHaveLength(2);
  });

  it('should leave out the primary assets no requirement reaches', () => {
    expect(model.nodes.some((node) => node.id === assetNodeId('untargeted'))).toBe(false);
  });

  it('should carry the breaking scenarios and the overall level', () => {
    const gdprNode = model.nodes.find((node) => node.id === requirementNodeId('gdpr'));
    const closingNode = model.nodes.find((node) => node.id === requirementNodeId('closing'));
    expect(gdprNode?.kind === 'requirement' && gdprNode.breakingScenarios).toEqual([{ id: 'scenario', name: 'Breach' }]);
    expect(closingNode?.kind === 'requirement' && closingNode.breakingScenarios).toEqual([]);
    const accounts = model.nodes.find((node) => node.id === assetNodeId('accounts'));
    expect(accounts?.kind === 'asset' && accounts.overallLevel).toBe('very_high');
  });

  it('should move the assets to the middle column when no resource is drawn', () => {
    const direct = buildRequirementsGraph([closing], assets, new Map());
    expect(direct.nodes.find((node) => node.kind === 'asset')?.level).toBe(1);
  });

  it('should draw a targeted resource no asset carries, without links', () => {
    const unused = buildRequirementsGraph([requirement('sla', { protectsAvailability: true, businessValueCategories: [services] })], assets, new Map());
    expect(unused.nodes.map((node) => node.id)).toEqual([requirementNodeId('sla'), resourceNodeId(services.id)]);
  });
});

describe('brokenFadedIds', () => {
  it('should hold the broken requirements and the links leaving them, nothing else', () => {
    expect([...brokenFadedIds(model)].sort()).toEqual([`gdpr>${personalData.id}`, requirementNodeId('gdpr')]);
  });

  it('should be empty with no broken requirement', () => {
    expect(brokenFadedIds(buildRequirementsGraph([gdpr], assets, new Map())).size).toBe(0);
  });
});

describe('requirementsGraphFocus', () => {
  it('should keep a requirement, its resources and the assets carrying them', () => {
    const focus = requirementsGraphFocus(model, requirementNodeId('gdpr'));
    expect([...focus.nodeIds].toSorted()).toEqual([
      assetNodeId('accounts'), assetNodeId('payroll'), requirementNodeId('gdpr'), resourceNodeId(personalData.id),
    ].toSorted());
    expect(focus.edgeIds.size).toBe(3);
  });

  it('should keep the requirements targeting a primary asset, directly or through a resource', () => {
    const shared = requirement('shared', { protectsAvailability: true, primaryAssets: [{ id: 'accounts', name: 'accounts' }] });
    const withShared = buildRequirementsGraph([gdpr, closing, shared], assets, new Map());
    const focus = requirementsGraphFocus(withShared, assetNodeId('accounts'));
    expect([...focus.nodeIds].toSorted()).toEqual([
      assetNodeId('accounts'), requirementNodeId('gdpr'), requirementNodeId('shared'), resourceNodeId(personalData.id),
    ].toSorted());
  });
});

describe('criteria', () => {
  const both = requirement('both', { protectsConfidentiality: true, protectsAvailability: true });

  it('should count the requirements protecting each criterion', () => {
    expect(criterionCounts([gdpr, closing, both])).toEqual({ confidentiality: 2, integrity: 0, availability: 2 });
  });

  it('should keep a requirement protecting at least one shown criterion', () => {
    expect(filterByCriteria([gdpr, closing, both], new Set(['availability'] as const)).map((row) => row.id)).toEqual(['gdpr', 'both']);
    expect(filterByCriteria([gdpr, closing, both], new Set(['confidentiality', 'availability'] as const))).toEqual([]);
  });
});

describe('buildRequirementsGraph with the risk scenarios layer', () => {
  const scenario = (id: string, primaryAssetIds: Array<string>, brokenRequirementIds: Array<string>): GraphRiskScenario => ({
    id,
    name: id,
    attackOutcome: { id: 'outcome', name: 'Espionage' },
    reachedCriteria: ['confidentiality'],
    primaryAssetIds,
    brokenRequirementIds,
    annualLoss: null,
  });
  const withScenarios = buildRequirementsGraph([gdpr, closing], assets, new Map(), [scenario('breach', ['accounts', 'untargeted'], ['gdpr'])]);

  it('should add a scenario node in the last column, linked to the drawn assets it targets and the requirements it breaks', () => {
    const node = withScenarios.nodes.find((candidate) => candidate.kind === 'scenario');

    expect(node?.id).toBe('scenario:breach');
    expect(node?.level).toBe(3);
    const edges = withScenarios.edges.filter((edge) => edge.scenarioKind !== undefined);
    expect(edges.map((edge) => [edge.source, edge.target, edge.scenarioKind])).toEqual([
      [assetNodeId('accounts'), 'scenario:breach', 'hits'],
      [requirementNodeId('gdpr'), 'scenario:breach', 'breaks'],
    ]);
  });

  it('should keep a requirement focus on its breaking scenario and an asset focus on the scenarios hitting it', () => {
    expect(requirementsGraphFocus(withScenarios, requirementNodeId('gdpr')).nodeIds.has('scenario:breach')).toBe(true);
    expect(requirementsGraphFocus(withScenarios, assetNodeId('accounts')).nodeIds.has('scenario:breach')).toBe(true);
    expect(requirementsGraphFocus(withScenarios, requirementNodeId('closing')).nodeIds.has('scenario:breach')).toBe(false);
  });

  it('should draw no scenario without the layer', () => {
    expect(model.nodes.some((node) => node.kind === 'scenario')).toBe(false);
  });
});

describe('buildInterestedPartiesGraph', () => {
  const owedTo = (partyId: string) => ({ interestedParties: [{ id: partyId, name: partyId }] });
  const chainAssets = [asset('stop', []), asset('middle', []), asset('far', []), asset('elsewhere', [])];
  const paths = new Map([['middle', ['stop', 'middle']], ['far', ['stop', 'middle', 'far']]]);
  const partiesModel = buildInterestedPartiesGraph(
    'stop',
    [{ requirementId: 'own', coveredAssetId: 'stop' }, { requirementId: 'remote', coveredAssetId: 'far' }],
    [requirement('own', owedTo('regulator')), requirement('remote', { interestedParties: [{ id: 'regulator', name: 'regulator' }, { id: 'customer', name: 'customer' }] })],
    chainAssets,
    paths,
    new Map(),
  );
  const levelOf = (id: string) => partiesModel.nodes.find((node) => node.id === id)?.level;

  it('should put the parties first, then the requirements, then the assets with the stopped one last', () => {
    expect([levelOf(partyNodeId('regulator')), levelOf(requirementNodeId('own')), levelOf(assetNodeId('far')), levelOf(assetNodeId('middle')), levelOf(assetNodeId('stop'))])
      .toEqual([0, 1, 2, 3, 4]);
    expect(levelOf(assetNodeId('elsewhere'))).toBeUndefined();
  });

  it('should draw each party once, owed every requirement at stake that names it', () => {
    expect(partiesModel.nodes.filter((node) => node.kind === 'party').map((node) => node.id)).toEqual([partyNodeId('regulator'), partyNodeId('customer')]);
    expect(partiesModel.edges.filter((edge) => edge.chain === 'owed-to').map((edge) => edge.id).toSorted()).toEqual(['customer>remote', 'regulator>own', 'regulator>remote']);
  });

  it('should link each dependent to the asset it depends on along the path, and each requirement to the asset it covers', () => {
    expect(partiesModel.edges.filter((edge) => edge.chain === 'depends-on').map((edge) => [edge.source, edge.target])).toEqual([
      [assetNodeId('middle'), assetNodeId('stop')],
      [assetNodeId('far'), assetNodeId('middle')],
    ]);
    expect(partiesModel.edges.filter((edge) => edge.chain === undefined).map((edge) => edge.id)).toEqual(['own>stop', 'remote>far']);
  });

  it('should keep a party sharp with its requirements when it is selected', () => {
    const focus = requirementsGraphFocus(partiesModel, partyNodeId('customer'));
    expect([...focus.nodeIds].toSorted()).toEqual([assetNodeId('far'), partyNodeId('customer'), requirementNodeId('remote')].toSorted());
  });
});

describe('buildRiskScenariosGraph', () => {
  const scenario = (id: string): GraphRiskScenario => ({
    id, name: id, attackOutcome: { id: 'outcome', name: 'Outcome' }, reachedCriteria: ['availability'], primaryAssetIds: [], brokenRequirementIds: [], annualLoss: null,
  });
  const scenariosModel = buildRiskScenariosGraph(
    'stop',
    [{ scenario: scenario('outage'), targetAssetId: 'stop' }, { scenario: scenario('breach'), targetAssetId: 'cloud' }],
    [asset('stop', []), asset('hosting', []), asset('cloud', []), asset('elsewhere', [])],
    new Map([['cloud', ['stop', 'hosting', 'cloud']]]),
  );

  it('should put the asset first, the providers on the way after it and the scenarios last', () => {
    expect(scenariosModel.nodes.map((node) => [node.id, node.level])).toEqual([
      [assetNodeId('stop'), 0],
      [assetNodeId('hosting'), 1],
      [assetNodeId('cloud'), 2],
      [scenarioNodeId('outage'), 3],
      [scenarioNodeId('breach'), 3],
    ]);
  });

  it('should link each asset to the one it depends on and each target to its scenario', () => {
    expect(scenariosModel.edges.map((edge) => [edge.source, edge.target, edge.chain ?? edge.scenarioKind])).toEqual([
      [assetNodeId('stop'), scenarioNodeId('outage'), 'hits'],
      [assetNodeId('stop'), assetNodeId('hosting'), 'depends-on'],
      [assetNodeId('hosting'), assetNodeId('cloud'), 'depends-on'],
      [assetNodeId('cloud'), scenarioNodeId('breach'), 'hits'],
    ]);
  });
});

describe('link kinds', () => {
  it('counts the links by kind and fades the ones of a kind without their nodes', () => {
    const counts = new Map(requirementsLinkKindCounts(model).map(({ kind, count }) => [kind, count]));
    const faded = requirementsLinkKindFadedIds(model, new Set(['targets']));

    expect(counts.get('targets')).toBe(model.edges.filter((edge) => edge.scenarioKind === undefined && edge.chain === undefined).length);
    expect(faded.size).toBe(counts.get('targets'));
    expect(model.nodes.some((node) => faded.has(node.id))).toBe(false);
  });
});

describe('withOwingParties', () => {
  const owedModel = buildRequirementsGraph([
    requirement('gdpr', { interestedParties: [{ id: 'subjects', name: 'Data subjects' }, { id: 'authority', name: 'Authority' }] }),
    requirement('closing', { interestedParties: [{ id: 'auditors', name: 'Auditors' }], primaryAssets: [{ id: 'ledger', name: 'ledger' }] }),
  ], assets, new Map());

  it('puts the parties in a column on the left, each linked only to the requirements owed to it', () => {
    const graph = withOwingParties(owedModel, [{ id: 'subjects', name: 'Data subjects' }, { id: 'auditors', name: 'Auditors' }]);

    expect(graph.nodes.filter((node) => node.kind === 'party').map((node) => [node.id, node.level])).toEqual([[partyNodeId('subjects'), 0], [partyNodeId('auditors'), 0]]);
    expect(graph.nodes.find((node) => node.id === requirementNodeId('gdpr'))?.level).toBe(1);
    expect(graph.edges.filter((edge) => edge.chain === 'owed-to').map((edge) => [edge.source, edge.target])).toEqual([
      [partyNodeId('subjects'), requirementNodeId('gdpr')],
      [partyNodeId('auditors'), requirementNodeId('closing')],
    ]);
  });

  it('leaves out a party the list does not hold', () => {
    const graph = withOwingParties(owedModel, [{ id: 'auditors', name: 'Auditors' }]);

    expect(graph.edges.some((edge) => edge.source === partyNodeId('authority'))).toBe(false);
    expect(graph.nodes.some((node) => node.id === partyNodeId('authority'))).toBe(false);
  });
});
