/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import type { GraphRequirement, GraphRequirementAsset } from '../requirements-graph-utils';
import { buildRequirementsGraph } from '../requirements-graph-utils';
import { requirementsGraphImageCaption } from './requirements-graph-image-caption';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

const personalData = { id: 'cat-personal', code: 'personal-data', name: 'Personal data' };

const asset = (id: string, confidentiality: GraphRequirementAsset['confidentiality'] = null): GraphRequirementAsset => ({
  id,
  name: id,
  businessFunction: null,
  availability: null,
  integrity: null,
  confidentiality,
  traceability: null,
  businessValueCategories: [{ id: personalData.id }],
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

const gdpr = requirement('gdpr', { protectsConfidentiality: true, protectsIntegrity: true, businessValueCategories: [personalData] });
const closing = requirement('closing', { protectsAvailability: true, primaryAssets: [{ id: 'ledger', name: 'ledger' }] });
const assets = [asset('accounts', 'very_high'), asset('ledger')];
const model = buildRequirementsGraph([gdpr, closing], assets, new Map([['gdpr', [{ id: 'scenario', name: 'Breach' }]]]));
const unfiltered = { hiddenCriteria: [], search: '' };

describe('requirementsGraphImageCaption', () => {
  it('should title the graph and count what it draws', () => {
    const caption = requirementsGraphImageCaption(model, unfiltered);

    expect(caption.title).toBe('Requirements and the primary assets they target');
    expect(caption.lines).toEqual(['2 requirements · 1 broken · 2 primary assets targeted']);
  });

  it('should leave the broken count out when no requirement is broken', () => {
    const caption = requirementsGraphImageCaption(buildRequirementsGraph([closing], assets, new Map()), unfiltered);

    expect(caption.lines).toEqual(['1 requirement · 1 primary asset targeted']);
  });

  it('should say the search and the criteria left out on a line of their own', () => {
    const caption = requirementsGraphImageCaption(model, { hiddenCriteria: ['availability'], search: '  gdpr ' });

    expect(caption.lines[1]).toBe('Search: gdpr · Requirements protecting: Confidentiality, Integrity');
  });

  it('should add no filter line while nothing narrows the graph', () => {
    expect(requirementsGraphImageCaption(model, { hiddenCriteria: [], search: '   ' }).lines).toHaveLength(1);
  });

  it('should count each kind of node, the criteria protected and the levels of the assets', () => {
    const legend = Object.fromEntries(requirementsGraphImageCaption(model, unfiltered).legend.map((section) => [
      section.title,
      section.entries.map((entry) => [entry.label, entry.count]),
    ]));

    expect(legend.Nodes).toEqual([['Requirement', 2], ['Broken', 1], ['Business resource', 1]]);
    expect(legend.Protects).toEqual([['Confidentiality', 1], ['Integrity', 1], ['Availability', 1]]);
    expect(legend['Overall level']).toEqual([['Very High', 1], ['Not set', 1]]);
  });

  it('should have no legend for an empty graph', () => {
    expect(requirementsGraphImageCaption({ nodes: [], edges: [] }, unfiltered).legend).toEqual([]);
  });
});
