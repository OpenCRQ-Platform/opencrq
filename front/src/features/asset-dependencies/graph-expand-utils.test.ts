import { describe, expect, it } from 'vitest';
import type { DependencyGraphEdge, DependencyGraphModel, DependencyGraphNode, DependencyGraphPayloadAsset } from './dependency-graph-utils';
import type { ExpansionSnapshot } from './graph-expand-utils';
import {
  expandChoices,
  foldedAssets,
  foldedNeighbours,
  hiddenCountLabel,
  MAX_EXPANSION_HISTORY,
  pickFolded,
  pushExpansion,
} from './graph-expand-utils';
import { EMPTY_FOLD_STATE } from './supporting-asset-folds-utils';

const asset = (id: string, categoryId: DependencyGraphPayloadAsset['categoryId']): DependencyGraphNode => ({
  id,
  label: id,
  kind: 'asset',
  level: 1,
  hiddenProviderCount: 0,
  asset: {
    id,
    name: id,
    derivedName: null,
    categoryId,
    criticality: 'unknown',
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

const link = (source: string, target: string, roles: DependencyGraphEdge['roles'] = null): DependencyGraphEdge => ({
  id: `${source}>${target}`, source, target, kind: 'depends_on', roles,
});

const primary: DependencyGraphNode = { id: 'primary', label: 'Billing', kind: 'primary', level: 0, asset: null, hiddenProviderCount: 0 };

/** The primary asset processes on two hosts and stores on a SaaS, all three folded in one group; the first host runs on a hypervisor, drawn. */
const model: DependencyGraphModel = {
  nodes: [primary, asset('host-1', 'host'), asset('host-2', 'host'), asset('saas', 'saas_application'), asset('hypervisor', 'host')],
  links: [
    link('primary', 'host-1', ['processes']),
    link('primary', 'host-2', ['processes', 'stores']),
    link('primary', 'saas', ['stores']),
    link('host-1', 'hypervisor'),
  ],
  hiddenAssetCount: 0,
};

const drawn: DependencyGraphModel = {
  nodes: [
    primary,
    { id: 'group', label: '', kind: 'group', level: 1, asset: null, hiddenProviderCount: 3, groupMemberIds: ['host-1', 'host-2', 'saas'] },
    asset('hypervisor', 'host'),
  ],
  links: [link('primary', 'group'), link('group', 'hypervisor')],
  hiddenAssetCount: 0,
};

describe('foldedNeighbours', () => {
  it('names the folded neighbours of each drawn node, whichever way the link runs', () => {
    expect(foldedNeighbours(model, drawn)).toEqual(new Map([
      ['primary', ['host-1', 'host-2', 'saas']],
      ['hypervisor', ['host-1']],
    ]));
  });

  it('names none once everything is drawn', () => {
    expect(foldedNeighbours(model, model).size).toBe(0);
  });
});

describe('expandChoices and pickFolded', () => {
  const assets = foldedAssets(model, ['host-1', 'host-2', 'saas', 'unknown'], 'primary');

  it('reads each folded asset type and the roles of its links to the node expanded from', () => {
    expect(assets).toEqual([
      { id: 'host-1', categoryId: 'host', roles: ['processes'] },
      { id: 'host-2', categoryId: 'host', roles: ['processes', 'stores'] },
      { id: 'saas', categoryId: 'saas_application', roles: ['stores'] },
    ]);
  });

  it('counts by type and by role, most frequent first', () => {
    expect(expandChoices(assets)).toEqual({
      types: [{ key: 'host', count: 2 }, { key: 'saas_application', count: 1 }],
      roles: [{ key: 'processes', count: 2 }, { key: 'stores', count: 2 }],
    });
  });

  it('keeps the ticked types, narrowed to the ticked roles once one is ticked', () => {
    expect(pickFolded(assets, new Set(['host']), new Set())).toEqual(['host-1', 'host-2']);
    expect(pickFolded(assets, new Set(['host', 'saas_application']), new Set(['stores']))).toEqual(['host-2', 'saas']);
    expect(pickFolded(assets, new Set(), new Set(['stores']))).toEqual([]);
  });
});

describe('hiddenCountLabel', () => {
  it('caps the bubble at 99', () => {
    expect(hiddenCountLabel(5)).toBe('5+');
    expect(hiddenCountLabel(120)).toBe('99+');
  });
});

describe('pushExpansion', () => {
  it('keeps the last expansions only', () => {
    let history: Array<ExpansionSnapshot> = [];
    for (let depth = 1; depth <= MAX_EXPANSION_HISTORY + 3; depth += 1) {
      history = pushExpansion(history, { fold: EMPTY_FOLD_STATE, depth });
    }
    expect(history).toHaveLength(MAX_EXPANSION_HISTORY);
    expect(history[0].depth).toBe(4);
  });
});
