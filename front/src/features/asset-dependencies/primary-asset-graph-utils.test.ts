import type { PrimaryToPrimaryLinkStrength, SecurityNeedLevel } from '@app/module/client';
import { describe, expect, it } from 'vitest';
import type { GraphRequirement, PrimaryGraphAsset, PrimaryGraphFilters, PrimaryGraphLink, RequirementLayer } from './primary-asset-graph-utils';
import type { GraphRiskScenario } from '../risk-scenarios/graph/scenario-graph-utils';
import { buildPrimaryAssetGraph, captionRank, categoryCounts, categoryFadedIds, categoryHiddenIds, concentrationStep, coveringRequirements, criterionCounts, edgeStrength, fadedIdsOfPrimary, isPinnedCaption, levelCategory, linkKindFadedIds, linksOfKeptAssets, linkTightness, packColumns, primaryLinkKindCounts, requirementsAtStake, strengthCounts, withoutFaded } from './primary-asset-graph-utils';
import { ANY_RESOURCE_TYPE, NO_RESOURCE_TYPE } from './primary-to-primary-links-utils';

const asset = (
  id: string,
  businessFunction: string,
  availability: SecurityNeedLevel | null = null,
  resourceIds: Array<string> = [],
): PrimaryGraphAsset => ({
  id,
  name: id,
  businessFunction,
  availability,
  integrity: null,
  confidentiality: null,
  traceability: null,
  businessValueCategories: resourceIds.map((resourceId) => ({ id: resourceId, code: resourceId, name: resourceId })),
});

const link = (
  id: string,
  dependentAssetId: string,
  providerAssetId: string,
  strength: PrimaryToPrimaryLinkStrength = 'critical',
  dependencyResourceTypeId: string | null = null,
): PrimaryGraphLink => ({
  id, dependentAssetId, providerAssetId, strength, dependencyResourceTypeId, dependencyResourceTypeName: dependencyResourceTypeId,
});

// Month-end closing depends on payroll and on the general ledger, payroll on HR management, which
// depends on recruiting, and archiving is linked to nothing.
const assets = [
  asset('closing', 'Finance', 'very_high'),
  asset('payroll', 'Finance', 'high'),
  asset('ledger', 'Finance'),
  asset('hr', 'HR', 'medium'),
  asset('recruiting', 'HR'),
  asset('archiving', 'Finance'),
];
const links = [
  link('l1', 'closing', 'payroll', 'important', 'people'),
  link('l2', 'closing', 'ledger', 'critical'),
  link('l3', 'payroll', 'hr', 'critical', 'people'),
  link('l4', 'hr', 'recruiting', 'minor'),
];

const everything = (overrides: Partial<PrimaryGraphFilters> = {}): PrimaryGraphFilters => ({
  keptIds: new Set(assets.map((candidate) => candidate.id)),
  hiddenStrengths: new Set(),
  resourceType: ANY_RESOURCE_TYPE,
  ...overrides,
});

const finance = new Set(['closing', 'payroll', 'ledger', 'archiving']);

describe('buildPrimaryAssetGraph', () => {
  it('should draw every linked asset and every link, and count the unlinked ones', () => {
    const model = buildPrimaryAssetGraph(assets, links, everything());

    expect(model.nodes.map((node) => node.id)).toEqual(['closing', 'payroll', 'ledger', 'hr', 'recruiting']);
    expect(model.edges.map((edge) => edge.id)).toEqual(['l1', 'l2', 'l3', 'l4']);
    expect(model.unlinkedCount).toBe(1);
  });

  it('should put the dependents on the left of what they depend on', () => {
    const columns = new Map(buildPrimaryAssetGraph(assets, links, everything()).nodes.map((node) => [node.id, node.level]));

    expect(columns).toEqual(new Map([['closing', 0], ['payroll', 1], ['ledger', 1], ['hr', 2], ['recruiting', 3]]));
  });

  it('should carry the overall level, the highest of the security needs', () => {
    const model = buildPrimaryAssetGraph(assets, links, everything());

    expect(model.nodes.find((node) => node.id === 'closing')?.overallLevel).toBe('very_high');
    expect(model.nodes.find((node) => node.id === 'ledger')?.overallLevel).toBeNull();
  });

  it('should keep a direct neighbour outside the node filters, faded, and nothing further', () => {
    const model = buildPrimaryAssetGraph(assets, links, everything({ keptIds: finance }));

    expect(model.nodes.map((node) => [node.id, node.outsideFilters])).toEqual([
      ['closing', false], ['payroll', false], ['ledger', false], ['hr', true],
    ]);
    expect(model.edges.map((edge) => edge.id)).toEqual(['l1', 'l2', 'l3']);
  });

  it('should leave out the links of a hidden strength', () => {
    const model = buildPrimaryAssetGraph(assets, links, everything({ hiddenStrengths: new Set(['critical']) }));

    expect(model.edges.map((edge) => edge.id)).toEqual(['l1', 'l4']);
    expect(model.nodes.map((node) => node.id)).toEqual(['closing', 'payroll', 'hr', 'recruiting']);
  });

  it('should keep only the links of the picked resource type, or those without one', () => {
    expect(buildPrimaryAssetGraph(assets, links, everything({ resourceType: 'people' })).edges.map((edge) => edge.id)).toEqual(['l1', 'l3']);
    expect(buildPrimaryAssetGraph(assets, links, everything({ resourceType: NO_RESOURCE_TYPE })).edges.map((edge) => edge.id)).toEqual(['l2', 'l4']);
  });

  it('should count among the kept assets only those without any link', () => {
    expect(buildPrimaryAssetGraph(assets, links, everything({ keptIds: new Set(['hr', 'recruiting']) })).unlinkedCount).toBe(0);
    expect(buildPrimaryAssetGraph(assets, links, everything({ keptIds: finance })).unlinkedCount).toBe(1);
  });

  it('should draw a mutual dependency as one edge carrying both links, in one column', () => {
    const model = buildPrimaryAssetGraph(assets, [link('m2', 'ledger', 'closing', 'minor'), link('m1', 'closing', 'ledger', 'unknown')], everything());

    expect(model.edges).toHaveLength(1);
    expect(model.edges[0].id).toBe('m1');
    expect(model.edges[0].links.map((candidate) => candidate.id)).toEqual(['m1', 'm2']);
    expect(new Set(model.nodes.map((node) => node.level)).size).toBe(1);
  });

  it('should skip a link whose end is missing from the assets', () => {
    expect(buildPrimaryAssetGraph(assets, [link('x', 'closing', 'gone')], everything()).edges).toEqual([]);
  });
});

describe('strengthCounts', () => {
  it('should count the links of each strength', () => {
    expect(strengthCounts(links)).toEqual({ critical: 2, important: 1, minor: 1, unknown: 0 });
  });
});

describe('linksOfKeptAssets', () => {
  it('should keep the links with at least one kept end', () => {
    expect(linksOfKeptAssets(links, new Set(['ledger', 'recruiting'])).map((candidate) => candidate.id)).toEqual(['l2', 'l4']);
  });
});

describe('edgeStrength', () => {
  it('should read a mutual dependency at its stronger link', () => {
    expect(edgeStrength({ id: 'm', source: 'a', target: 'b', links: [link('m', 'a', 'b', 'unknown'), link('n', 'b', 'a', 'minor')] })).toBe('minor');
  });
});

const requirement = (
  id: string,
  criteria: { c?: boolean, i?: boolean, a?: boolean },
  targets: { assets?: Array<string>, resources?: Array<string> },
): GraphRequirement => ({
  id,
  name: id,
  interestedParties: [{ id: 'party', name: 'Party' }],
  protectsConfidentiality: criteria.c ?? false,
  protectsIntegrity: criteria.i ?? false,
  protectsAvailability: criteria.a ?? false,
  primaryAssets: (targets.assets ?? []).map((assetId) => ({ id: assetId })),
  businessValueCategories: (targets.resources ?? []).map((resourceId) => ({ id: resourceId, code: resourceId, name: resourceId })),
});

// HR management and archiving carry personal data; salaries rest on payroll, statutory accounts on
// month-end closing, and the GDPR requirement on personal data wherever it is held.
const layerAssets = assets.map((candidate) => (candidate.id === 'hr' || candidate.id === 'archiving'
  ? asset(candidate.id, candidate.businessFunction ?? '', candidate.availability, ['personal'])
  : candidate));
const requirements = [
  requirement('salaries', { a: true }, { assets: ['payroll'] }),
  requirement('accounts', { i: true, a: true }, { assets: ['closing'] }),
  requirement('gdpr', { c: true, i: true }, { resources: ['personal'] }),
];
const layer = (overrides: Partial<RequirementLayer> = {}): RequirementLayer => ({
  requirements,
  brokenIds: new Set(),
  hiddenCriteria: new Set(),
  ...overrides,
});

describe('buildPrimaryAssetGraph with the requirements layer', () => {
  it('should draw the requirements in the leftmost column, the assets one column further', () => {
    const model = buildPrimaryAssetGraph(layerAssets, links, everything(), layer());

    expect(model.requirements.map((node) => [node.id, node.level])).toEqual([['salaries', 0], ['accounts', 0], ['gdpr', 0]]);
    expect(new Map(model.nodes.map((node) => [node.id, node.level]))).toEqual(new Map([
      ['closing', 1], ['payroll', 2], ['ledger', 2], ['hr', 3], ['recruiting', 4], ['archiving', 1],
    ]));
  });

  it('should unfold a business resource into a link to each asset carrying it, pointing at the requirement', () => {
    const model = buildPrimaryAssetGraph(layerAssets, links, everything(), layer());

    expect(model.requirementLinks.map((drawn) => [drawn.source, drawn.target, drawn.direct, drawn.resources.map((resource) => resource.id)])).toEqual([
      ['salaries', 'payroll', true, []],
      ['accounts', 'closing', true, []],
      ['gdpr', 'hr', false, ['personal']],
      ['gdpr', 'archiving', false, ['personal']],
    ]);
  });

  it('should draw an asset a requirement covers without any dependency, and stop counting it as undrawn', () => {
    const model = buildPrimaryAssetGraph(layerAssets, links, everything(), layer());

    expect(model.nodes.some((node) => node.id === 'archiving')).toBe(true);
    expect(model.unlinkedCount).toBe(0);
  });

  it('should keep only the requirements protecting a shown criterion', () => {
    const model = buildPrimaryAssetGraph(layerAssets, links, everything(), layer({ hiddenCriteria: new Set(['confidentiality', 'integrity']) }));

    expect(model.requirements.map((node) => node.id)).toEqual(['salaries', 'accounts']);
    expect(model.nodes.some((node) => node.id === 'archiving')).toBe(false);
    expect(model.unlinkedCount).toBe(1);
  });

  it('should draw a requirement only when an asset it covers is drawn', () => {
    const model = buildPrimaryAssetGraph(layerAssets, links, everything({ keptIds: new Set(['recruiting']) }), layer());

    expect(model.requirements.map((node) => node.id)).toEqual(['gdpr']);
    expect(model.requirementLinks.map((drawn) => drawn.target)).toEqual(['hr']);
  });

  it('should mark a requirement a scenario of the scope breaks', () => {
    const model = buildPrimaryAssetGraph(layerAssets, links, everything(), layer({ brokenIds: new Set(['gdpr']) }));

    expect(model.requirements.map((node) => [node.id, node.broken])).toEqual([['salaries', false], ['accounts', false], ['gdpr', true]]);
  });

  it('should leave the graph of the dependencies untouched with the layer off', () => {
    const model = buildPrimaryAssetGraph(layerAssets, links, everything());

    expect(model.requirements).toEqual([]);
    expect(model.requirementLinks).toEqual([]);
    expect(model.nodes.find((node) => node.id === 'closing')?.level).toBe(0);
  });
});

describe('fadedIdsOfPrimary', () => {
  it('should hold what a hidden strength leaves out of the drawing, nodes and links alike', () => {
    const drawn = buildPrimaryAssetGraph(assets, links, everything());
    const kept = buildPrimaryAssetGraph(assets, links, everything({ hiddenStrengths: new Set(['minor']) }));

    expect([...fadedIdsOfPrimary(drawn, kept)].sort()).toEqual(['l4', 'recruiting']);
  });

  it('should hold a link whose strength is hidden though both of its ends stay drawn', () => {
    const drawn = buildPrimaryAssetGraph(assets, links, everything());
    const kept = buildPrimaryAssetGraph(assets, links, everything({ hiddenStrengths: new Set(['important']) }));

    expect([...fadedIdsOfPrimary(drawn, kept)]).toEqual(['l1']);
  });

  it('should hold the requirements and their links a hidden strength leaves out', () => {
    const drawn = buildPrimaryAssetGraph(layerAssets, links, everything({ keptIds: new Set(['recruiting']) }), layer());
    const kept = buildPrimaryAssetGraph(layerAssets, links, everything({ keptIds: new Set(['recruiting']), hiddenStrengths: new Set(['minor']) }), layer());

    expect([...fadedIdsOfPrimary(drawn, kept)].sort()).toEqual(['gdpr', 'gdpr>hr', 'hr', 'l4', 'recruiting']);
  });

  it('should be empty when nothing is hidden', () => {
    const drawn = buildPrimaryAssetGraph(assets, links, everything());

    expect(fadedIdsOfPrimary(drawn, drawn).size).toBe(0);
  });
});

describe('categoryCounts', () => {
  it('should count the drawn assets by overall level, those with none apart', () => {
    const counts = categoryCounts(buildPrimaryAssetGraph(assets, links, everything()));

    expect(counts.get(levelCategory('very_high'))).toBe(1);
    expect(counts.get(levelCategory(null))).toBe(2);
    expect(counts.get(levelCategory('low'))).toBeUndefined();
    expect(counts.has('requirement')).toBe(false);
  });

  it('should count the requirements, and the broken ones among them', () => {
    const counts = categoryCounts(buildPrimaryAssetGraph(layerAssets, links, everything(), layer({ brokenIds: new Set(['gdpr']) })));

    expect(counts.get('requirement')).toBe(3);
    expect(counts.get('broken')).toBe(1);
  });
});

describe('the legend gestures with centres', () => {
  const model = buildPrimaryAssetGraph(assets, links, everything());
  const none = new Set([levelCategory(null)]);

  it('should leave the centres out of a count', () => {
    expect(categoryCounts(model, new Set(['ledger'])).get(levelCategory(null))).toBe(1);
    expect(categoryCounts(model, new Set(['ledger', 'recruiting'])).get(levelCategory(null))).toBe(0);
  });

  it('should fade the nodes of a level but the centres', () => {
    const faded = categoryFadedIds(model, none, new Set(['ledger']));

    expect(faded.has('ledger')).toBe(false);
    expect(faded.has('recruiting')).toBe(true);
  });

  it('should hide the nodes of a level but the centres', () => {
    expect([...categoryHiddenIds(model, none)].sort()).toEqual(['ledger', 'recruiting']);
    expect([...categoryHiddenIds(model, none, new Set(['ledger']))]).toEqual(['recruiting']);
    expect(categoryHiddenIds(model, none, new Set(['ledger', 'recruiting'])).size).toBe(0);
  });
});

describe('categoryFadedIds', () => {
  it('should hold the nodes of a faded level and the links touching them', () => {
    const model = buildPrimaryAssetGraph(assets, links, everything());

    expect([...categoryFadedIds(model, new Set([levelCategory(null)]))].sort()).toEqual(['l2', 'l4', 'ledger', 'recruiting']);
  });

  it('should hold the broken requirements and their links alone with the broken row faded', () => {
    const model = buildPrimaryAssetGraph(layerAssets, links, everything(), layer({ brokenIds: new Set(['gdpr']) }));

    expect([...categoryFadedIds(model, new Set(['broken']))].sort()).toEqual(['gdpr', 'gdpr>archiving', 'gdpr>hr']);
  });

  it('should hold every requirement with the requirement row faded', () => {
    const model = buildPrimaryAssetGraph(layerAssets, links, everything(), layer());

    expect(categoryFadedIds(model, new Set(['requirement'])).has('salaries')).toBe(true);
    expect(categoryFadedIds(model, new Set(['requirement'])).has('closing')).toBe(false);
  });

  it('should be empty with nothing faded', () => {
    expect(categoryFadedIds(buildPrimaryAssetGraph(assets, links, everything()), new Set()).size).toBe(0);
  });
});

describe('withoutFaded', () => {
  it('should leave the nodes and links the filter keeps', () => {
    const drawn = buildPrimaryAssetGraph(assets, links, everything());
    const kept = buildPrimaryAssetGraph(assets, links, everything({ hiddenStrengths: new Set(['minor']) }));
    const left = withoutFaded(drawn, fadedIdsOfPrimary(drawn, kept));

    expect(left.nodes.map((node) => node.id)).toEqual(kept.nodes.map((node) => node.id));
    expect(left.edges.map((edge) => edge.id)).toEqual(kept.edges.map((edge) => edge.id));
  });
});

describe('requirementsAtStake', () => {
  const model = buildPrimaryAssetGraph(layerAssets, links, everything(), layer());

  it('should list the requirements on the asset, then on its dependents, each through the nearest one it covers', () => {
    expect(requirementsAtStake(model, 'hr').map(({ node, reach }) => [node.id, reach])).toEqual([
      ['gdpr', { kind: 'own', direct: false, resources: [{ id: 'personal', code: 'personal', name: 'personal' }] }],
      ['salaries', { kind: 'dependent', assetId: 'payroll' }],
      ['accounts', { kind: 'dependent', assetId: 'closing' }],
    ]);
  });

  it('should leave out the requirements on what the asset depends on', () => {
    expect(requirementsAtStake(model, 'payroll').map(({ node }) => node.id)).toEqual(['salaries', 'accounts']);
  });

  it('should keep the requirements on a dependent the asset also depends on, through a loop', () => {
    const looped = buildPrimaryAssetGraph(layerAssets, [...links, link('l5', 'recruiting', 'closing')], everything(), layer());

    expect(requirementsAtStake(looped, 'hr').map(({ node }) => node.id)).toEqual(['gdpr', 'salaries', 'accounts']);
  });
});

describe('criterionCounts', () => {
  it('should count the requirements protecting each criterion', () => {
    expect(criterionCounts(requirements)).toEqual({ confidentiality: 1, integrity: 2, availability: 2 });
  });
});

describe('packColumns', () => {
  const ROW_GAP = 130;
  const COLUMN_WIDTH = 260;
  const graphOf = (graphAssets: Array<PrimaryGraphAsset>, graphLinks: Array<PrimaryGraphLink>) => packColumns(
    buildPrimaryAssetGraph(graphAssets, graphLinks, { keptIds: new Set(graphAssets.map((candidate) => candidate.id)), hiddenStrengths: new Set(), resourceType: ANY_RESOURCE_TYPE }),
    ROW_GAP,
    COLUMN_WIDTH,
    2,
  );
  const cellOf = (model: ReturnType<typeof graphOf>, id: string) => {
    const node = model.nodes.find((candidate) => candidate.id === id);
    return [node?.level, node?.pinnedY];
  };

  it('keeps a short chain in its columns, each node on the middle row', () => {
    const model = graphOf([asset('closing', 'Finance'), asset('payroll', 'Finance'), asset('hr', 'HR')], [
      link('l1', 'closing', 'payroll'),
      link('l2', 'payroll', 'hr'),
    ]);

    expect(['closing', 'payroll', 'hr'].map((id) => cellOf(model, id))).toEqual([[0, 0], [1, 0], [2, 0]]);
  });

  it('splits a column too tall for the canvas into neighbouring columns, its nodes on distinct rows', () => {
    const dependents = Array.from({ length: 10 }, (_, index) => `dependent-${index}`);
    const model = graphOf([...dependents, 'provider'].map((id) => asset(id, 'Ops')), dependents.map((id) => link(`to-${id}`, id, 'provider')));

    const cells = dependents.map((id) => cellOf(model, id));
    expect(new Set(cells.map(([level]) => level))).toEqual(new Set([0, 1, 2]));
    expect(new Set(cells.map((cell) => cell.join()))).toHaveProperty('size', 10);
    expect(cellOf(model, 'provider')[0]).toBe(3);
    const firstColumn = cells.filter(([level]) => level === 0).map(([, row]) => row ?? 0).sort((first, second) => first - second);
    expect(firstColumn[1] - firstColumn[0]).toBe(ROW_GAP);
  });

  it('puts the dependents of one provider next to each other', () => {
    const model = graphOf(['a1', 'b1', 'a2', 'b2', 'pa', 'pb'].map((id) => asset(id, 'Ops')), [
      link('l1', 'a1', 'pa'),
      link('l2', 'a2', 'pa'),
      link('l3', 'b1', 'pb'),
      link('l4', 'b2', 'pb'),
    ]);

    const rowOf = (id: string) => cellOf(model, id)[1] ?? 0;
    const groups = ['a1', 'b1', 'a2', 'b2'].sort((first, second) => rowOf(first) - rowOf(second)).map((id) => id[0]).join('');
    expect(['aabb', 'bbaa']).toContain(groups);
  });
});

describe('concentrationStep', () => {
  it('keeps an asset taking down fewer than two at the smallest step', () => {
    expect(concentrationStep(0, 12)).toBe(0);
    expect(concentrationStep(1, 12)).toBe(0);
  });

  it('ranks the rest by thirds of the largest count', () => {
    expect([2, 4, 5, 8, 9, 12].map((count) => concentrationStep(count, 12))).toEqual([1, 1, 2, 2, 3, 3]);
  });

  it('puts the largest count at the top step however small it is', () => {
    expect(concentrationStep(2, 2)).toBe(3);
  });
});

describe('captionRank', () => {
  const plain = { pinned: false, ring: undefined, matched: false, step: 0, levelRank: 0 };

  it('ranks the selected and hovered nodes first', () => {
    expect(captionRank({ ...plain, pinned: true, step: 3 }, 3)).toBe(0);
  });

  it('ranks a node of the two biggest steps right after them, before the selected chain and the search matches', () => {
    const biggest = captionRank({ ...plain, step: 2 }, 3);
    expect(biggest).toBeGreaterThan(0);
    expect(captionRank({ ...plain, step: 3, ring: 1, matched: true }, 3)).toBe(biggest);
    expect(biggest).toBeLessThan(captionRank({ ...plain, ring: 1 }, 3));
    expect(biggest).toBeLessThan(captionRank({ ...plain, matched: true }, 3));
  });

  it('keeps the other nodes of the chain nearest first, then the matches, then the rest by step and level', () => {
    const ranks = [
      captionRank({ ...plain, ring: 1 }, 3),
      captionRank({ ...plain, ring: 2 }, 3),
      captionRank({ ...plain, matched: true }, 3),
      captionRank({ ...plain, step: 1, levelRank: 0 }, 3),
      captionRank({ ...plain, step: 1, levelRank: 3 }, 3),
      captionRank({ ...plain, step: 0, levelRank: 0 }, 3),
    ];
    expect(ranks).toEqual([...ranks].sort((first, second) => first - second));
    expect(new Set(ranks).size).toBe(ranks.length);
  });

  it('paints the names of the pinned ranks even over a node, and the rest only where they fit', () => {
    expect(isPinnedCaption(captionRank({ ...plain, step: 3 }, 3))).toBe(true);
    expect(isPinnedCaption(captionRank({ ...plain, ring: 2 }, 3))).toBe(true);
    expect(isPinnedCaption(captionRank({ ...plain, step: 1 }, 3))).toBe(false);
    expect(isPinnedCaption(captionRank({ ...plain, step: null }, 3))).toBe(false);
  });
});

describe('coveringRequirements', () => {
  it('should count the requirements covering an asset, directly or through a resource it carries, and the broken ones', () => {
    const model = buildPrimaryAssetGraph(layerAssets, links, everything(), layer({ brokenIds: new Set(['gdpr']) }));

    expect(coveringRequirements(model, 'hr')).toEqual({ count: 1, broken: 1 });
    expect(coveringRequirements(model, 'payroll')).toEqual({ count: 1, broken: 0 });
    expect(coveringRequirements(model, 'ledger')).toEqual({ count: 0, broken: 0 });
  });
});

describe('linkTightness', () => {
  it('ranks the strengths from the loosest to the tightest, with an unknown one between minor and important', () => {
    expect([linkTightness('minor'), linkTightness('unknown'), linkTightness('important'), linkTightness('critical')]).toEqual([0, 0.25, 0.5, 1]);
  });
});

describe('buildPrimaryAssetGraph with the risk scenarios layer', () => {
  const scenario = (id: string, primaryAssetIds: Array<string>, brokenRequirementIds: Array<string> = []): GraphRiskScenario => ({
    id,
    name: id,
    attackOutcome: { id: 'outcome', name: 'Service disruption' },
    reachedCriteria: ['availability'],
    primaryAssetIds,
    brokenRequirementIds,
    annualLoss: 1200,
  });

  it('should add a scenario linked to the drawn assets it targets, to the right of the assets', () => {
    const model = buildPrimaryAssetGraph(assets, links, everything(), undefined, { scenarios: [scenario('outage', ['payroll', 'archiving', 'nowhere'])] });

    expect(model.scenarios.map((node) => node.id)).toEqual(['outage']);
    expect(model.scenarioLinks.map((drawn) => [drawn.source, drawn.target, drawn.kind])).toEqual([['payroll', 'outage', 'hits']]);
    expect(model.scenarios[0].level).toBeGreaterThan(Math.max(...model.nodes.map((node) => node.level)));
  });

  it('should leave out a scenario whose assets are not drawn and never draw an asset for it', () => {
    const model = buildPrimaryAssetGraph(assets, links, everything(), undefined, { scenarios: [scenario('lonely', ['archiving'])] });

    expect(model.scenarios).toEqual([]);
    expect(model.nodes.map((node) => node.id)).not.toContain('archiving');
  });

  it('should link a scenario to the drawn requirement it breaks and draw only the breaking ones when asked', () => {
    const requirementLayer: RequirementLayer = {
      requirements: [{
        id: 'uptime',
        name: 'uptime',
        interestedParties: [{ id: 'party', name: 'Party' }],
        protectsConfidentiality: false,
        protectsIntegrity: false,
        protectsAvailability: true,
        primaryAssets: [{ id: 'payroll' }],
        businessValueCategories: [],
      }],
      brokenIds: new Set(['uptime']),
      hiddenCriteria: new Set(),
    };
    const model = buildPrimaryAssetGraph(assets, links, everything(), requirementLayer, {
      scenarios: [scenario('outage', ['payroll'], ['uptime']), scenario('other', ['ledger'])],
      onlyBreaking: new Set(['uptime']),
    });

    expect(model.scenarios.map((node) => node.id)).toEqual(['outage']);
    expect(model.scenarioLinks.map((drawn) => [drawn.source, drawn.kind]).toSorted()).toEqual([['payroll', 'hits'], ['uptime', 'breaks']]);
  });

  it('should count, fade and fold scenarios like any other node', () => {
    const model = buildPrimaryAssetGraph(assets, links, everything(), undefined, { scenarios: [scenario('outage', ['payroll'])] });

    expect(categoryCounts(model).get('scenario')).toBe(1);
    const faded = categoryFadedIds(model, new Set(['scenario']));
    expect(faded.has('outage')).toBe(true);
    expect(withoutFaded(model, faded).scenarioLinks).toEqual([]);
  });
});

describe('link kinds', () => {
  it('counts the links between primary assets and fades them without their nodes', () => {
    const model = buildPrimaryAssetGraph(assets, links, everything());
    const counts = primaryLinkKindCounts(model);
    const faded = linkKindFadedIds(model, new Set(['depends_on']));

    expect(counts).toEqual([{ kind: 'depends_on', count: model.edges.reduce((sum, edge) => sum + edge.links.length, 0) }]);
    expect([...faded].sort()).toEqual(model.edges.map((edge) => edge.id).sort());
    expect(model.nodes.some((node) => faded.has(node.id))).toBe(false);
  });
});
