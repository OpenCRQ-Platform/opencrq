import { describe, expect, it } from 'vitest';
import type { DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode } from './dependency-graph-utils';
import { fadedIdsOf, INTERNET_NODE_ID } from './dependency-graph-utils';
import {
  EMPTY_FOLD_STATE,
  FOLD_PAGE_SIZE,
  foldGroupId,
  foldSupportingAssets,
  isMoreNode,
  MEMBER_LIST_LIMIT,
  MIN_FOLDED,
  nextPage,
  pickMembers,
  searchGroupMembers,
} from './supporting-asset-folds-utils';

const asset = (id: string, categoryId: 'host' | 'web_application' = 'host', criticality: 'high' | 'low' | 'unknown' = 'unknown'): DependencyGraphNode => ({
  id,
  label: id,
  type: 'supporting-asset',
  level: 1,
  hiddenProviderCount: 0,
  asset: {
    id,
    name: id,
    derivedName: null,
    categoryId,
    criticality,
    exposure: 'internal',
    ownerName: null,
    firstSeenAt: null,
    lastSeenAt: null,
    postureScore: null,
    criticalFindingCount: 0,
    highFindingCount: 0,
    supportedPrimaryAssetCount: 0,
  },
});

const primary: DependencyGraphNode = { id: 'primary', label: 'Billing', type: 'primary-asset', level: 0, asset: null, hiddenProviderCount: 0 };

const supports = (id: string, roles: DependencyGraphEdge['roles'] = ['processes']): DependencyGraphEdge => ({
  id: `l-${id}`, source: 'primary', target: id, kind: 'depends_on', roles,
});

const hosts = (count: number): Array<string> => Array.from({ length: count }, (_, index) => `host-${String(index).padStart(3, '0')}`);

const modelOf = (nodes: Array<DependencyGraphNode>, links: Array<DependencyGraphEdge>): DependencyGraphModel => ({
  nodes: [primary, ...nodes], links, hiddenAssetCount: 0,
});

const none: ReadonlySet<string> = new Set();
const HOSTS = foldGroupId('primary', 'provider', 'host');

describe('foldSupportingAssets', () => {
  it('leaves up to three assets of a type around a carrier drawn, and folds from four', () => {
    const three = hosts(MIN_FOLDED - 1);
    const kept = modelOf(three.map((id) => asset(id)), three.map((id) => supports(id)));
    expect(foldSupportingAssets(kept, EMPTY_FOLD_STATE, none)).toBe(kept);

    const four = hosts(MIN_FOLDED);
    const folded = foldSupportingAssets(modelOf(four.map((id) => asset(id)), four.map((id) => supports(id))), EMPTY_FOLD_STATE, none);
    expect(folded.nodes.filter((node) => node.type === 'group').map((node) => [node.id, node.hiddenProviderCount, node.groupTotal])).toEqual([[HOSTS, 4, 4]]);
    expect(folded.nodes.filter((node) => node.type === 'supporting-asset')).toHaveLength(0);
  });

  it('folds one group per type, and counts the types apart', () => {
    const many = hosts(5);
    const apps = ['app-0', 'app-1', 'app-2', 'app-3'];
    const folded = foldSupportingAssets(
      modelOf([...many.map((id) => asset(id)), ...apps.map((id) => asset(id, 'web_application'))], [...many, ...apps].map((id) => supports(id))),
      EMPTY_FOLD_STATE,
      none,
    );
    expect(folded.nodes.filter((node) => node.type === 'group').map((node) => [node.group, node.hiddenProviderCount])).toEqual([
      [{ by: 'type', categoryId: 'host' }, 5],
      [{ by: 'type', categoryId: 'web_application' }, 4],
    ]);
  });

  it('merges the links into one that carries the strongest strength and every role', () => {
    const ids = hosts(4);
    const links = ids.map((id, index): DependencyGraphEdge => ({
      ...supports(id, index % 2 === 0 ? ['processes'] : ['stores']),
      strength: index === 2 ? 'critical' : 'minor',
    }));
    const folded = foldSupportingAssets(modelOf(ids.map((id) => asset(id)), links), EMPTY_FOLD_STATE, none);

    expect(folded.links).toHaveLength(1);
    expect(folded.links[0]).toMatchObject({ source: 'primary', target: HOSTS, roles: ['processes', 'stores'], strength: 'critical', mergedCount: 4, grouped: true });
  });

  it('keeps an asset that links two nodes, an exempt one and one with a fold of its own drawn', () => {
    const ids = hosts(6);
    const shared = asset('shared');
    const other: DependencyGraphNode = { ...primary, id: 'other', label: 'Other' };
    const aggregate: DependencyGraphNode = { id: 'aggregate:host-001', label: '', type: 'aggregate', level: 2, asset: null, hiddenProviderCount: 3 };
    const model = {
      ...modelOf([...ids.map((id) => asset(id)), shared], [
        ...ids.map((id) => supports(id)),
        supports('shared'),
        { id: 'l-other', source: 'other', target: 'shared', kind: 'depends_on', roles: ['stores'] },
        { id: 'agg', source: 'host-001', target: aggregate.id, kind: 'beyond_depth', roles: null },
      ]),
    };
    model.nodes.push(other, aggregate);

    const folded = foldSupportingAssets(model, EMPTY_FOLD_STATE, new Set(['host-000']));

    expect(folded.nodes.find((node) => node.id === HOSTS)?.groupMemberIds).toEqual(['host-002', 'host-003', 'host-004', 'host-005']);
    expect(folded.nodes.filter((node) => node.type === 'supporting-asset').map((node) => node.id).sort()).toEqual(['host-000', 'host-001', 'shared']);
  });

  it('carries the link of an internet-facing member to the internet node, once', () => {
    const ids = hosts(4);
    const internet: DependencyGraphNode = { id: INTERNET_NODE_ID, label: 'Internet', type: 'internet', level: 2, asset: null, hiddenProviderCount: 0 };
    const model = modelOf([...ids.map((id) => asset(id)), internet], [
      ...ids.map((id) => supports(id)),
      ...ids.map((id): DependencyGraphEdge => ({ id: `net-${id}`, source: id, target: INTERNET_NODE_ID, kind: 'internet_exposure', roles: null })),
    ]);

    const folded = foldSupportingAssets(model, EMPTY_FOLD_STATE, none);

    expect(folded.links.map((link) => [link.source, link.target])).toEqual([['primary', HOSTS], [HOSTS, INTERNET_NODE_ID]]);
  });

  it('draws a page of 25 in the most critical order and leaves "+ n more" for the rest', () => {
    const ids = hosts(118);
    const model = modelOf(
      ids.map((id, index) => asset(id, 'host', index === 117 ? 'high' : 'low')),
      ids.map((id) => supports(id)),
    );

    const folded = foldSupportingAssets(model, nextPage(EMPTY_FOLD_STATE, HOSTS), none);
    const drawn = folded.nodes.filter((node) => node.type === 'supporting-asset').map((node) => node.id);
    const rest = folded.nodes.find((node) => node.id === HOSTS);

    expect(drawn).toHaveLength(FOLD_PAGE_SIZE);
    expect(drawn).toContain('host-117');
    expect(rest?.hiddenProviderCount).toBe(118 - FOLD_PAGE_SIZE);
    expect(rest !== undefined && isMoreNode(rest)).toBe(true);
    expect(folded.links.filter((link) => link.target === HOSTS)).toHaveLength(1);
    expect(folded.links.filter((link) => link.target !== HOSTS)).toHaveLength(FOLD_PAGE_SIZE);
  });

  it('draws the next page, then everything once fewer than two are left', () => {
    const ids = hosts(52);
    const model = modelOf(ids.map((id) => asset(id)), ids.map((id) => supports(id)));
    const twice = nextPage(nextPage(EMPTY_FOLD_STATE, HOSTS), HOSTS);

    const second = foldSupportingAssets(model, twice, none);
    expect(second.nodes.filter((node) => node.type === 'supporting-asset')).toHaveLength(50);
    expect(second.nodes.find((node) => node.id === HOSTS)?.hiddenProviderCount).toBe(2);

    const third = foldSupportingAssets(model, nextPage(twice, HOSTS), none);
    expect(third.nodes.some((node) => node.type === 'group')).toBe(false);
    expect(third.nodes.filter((node) => node.type === 'supporting-asset')).toHaveLength(52);
  });

  it('draws one picked asset alone and counts the group one less', () => {
    const ids = hosts(10);
    const model = modelOf(ids.map((id) => asset(id)), ids.map((id) => supports(id)));

    const folded = foldSupportingAssets(model, pickMembers(EMPTY_FOLD_STATE, ['host-007']), none);

    expect(folded.nodes.filter((node) => node.type === 'supporting-asset').map((node) => node.id)).toEqual(['host-007']);
    expect(folded.nodes.find((node) => node.id === HOSTS)?.hiddenProviderCount).toBe(9);
    expect(folded.links.map((link) => [link.source, link.target])).toContainEqual(['primary', 'host-007']);
  });

  it('keeps the group box while assets are only picked, and turns it into "+ n more" once a page is drawn', () => {
    const ids = hosts(40);
    const model = modelOf(ids.map((id) => asset(id)), ids.map((id) => supports(id)));

    const picked = foldSupportingAssets(model, pickMembers(EMPTY_FOLD_STATE, ['host-007']), none).nodes.find((node) => node.id === HOSTS);
    const paged = foldSupportingAssets(model, pickMembers(nextPage(EMPTY_FOLD_STATE, HOSTS), ['host-039']), none).nodes.find((node) => node.id === HOSTS);

    expect(picked !== undefined && isMoreNode(picked)).toBe(false);
    expect(paged !== undefined && isMoreNode(paged)).toBe(true);
  });

  it('does not depend on the order the payload came in', () => {
    const ids = hosts(8);
    const model = modelOf(ids.map((id) => asset(id)), ids.map((id) => supports(id)));
    const reversed = { ...model, nodes: [primary, ...[...model.nodes.slice(1)].reverse()] };
    const page = nextPage(EMPTY_FOLD_STATE, HOSTS);

    const first = foldSupportingAssets(model, page, none).nodes.find((node) => node.id === HOSTS)?.groupMemberIds;
    const second = foldSupportingAssets(reversed, page, none).nodes.find((node) => node.id === HOSTS)?.groupMemberIds;

    expect(second).toEqual(first);
  });

  it('fades a group once every member is faded, and the link it merges', () => {
    const ids = hosts(5);
    const model = modelOf(ids.map((id) => asset(id)), ids.map((id) => supports(id)));
    const kept = { ...model, nodes: [primary], links: [] };

    const faded = fadedIdsOf(foldSupportingAssets(model, EMPTY_FOLD_STATE, none), kept);

    expect([...faded].sort()).toEqual([HOSTS, `fold-link:primary>${HOSTS}:depends_on`].sort());
  });
});

describe('searchGroupMembers', () => {
  const members = ['Alpha web', 'beta WEB', 'Gamma db', 'Éclair web'].map((label) => ({ ...asset(label.toLowerCase()), label }));
  const ids = members.map((node) => node.id);

  it('lists every member by criticality then name when the search is empty', () => {
    const { rows, more, total } = searchGroupMembers(members, ids, '');

    expect(rows.map((row) => row.label)).toEqual(['Alpha web', 'beta WEB', 'Éclair web', 'Gamma db']);
    expect([more, total]).toEqual([0, 4]);
  });

  it('matches without regard to case or accents, and only among the members named', () => {
    expect(searchGroupMembers(members, ids, 'ECLAIR').rows.map((row) => row.label)).toEqual(['Éclair web']);
    expect(searchGroupMembers(members, ['gamma db'], 'web').rows).toEqual([]);
  });

  it('caps the rows and counts the matches left out', () => {
    const many = hosts(MEMBER_LIST_LIMIT + 7).map((id) => asset(id));

    const { rows, more } = searchGroupMembers(many, many.map((node) => node.id), 'host', MEMBER_LIST_LIMIT);

    expect(rows).toHaveLength(MEMBER_LIST_LIMIT);
    expect(more).toBe(7);
  });
});
