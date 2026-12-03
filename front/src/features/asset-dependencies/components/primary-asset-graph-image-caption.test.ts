/** @vitest-environment jsdom */
import { i18n } from '@lingui/core';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PrimaryGraphModel } from '../primary-asset-graph-utils';
import { primaryAssetGraphFilterLines, primaryAssetGraphImageCaption } from './primary-asset-graph-image-caption';

beforeAll(() => {
  i18n.load('en', {});
  i18n.activate('en');
});

const empty: PrimaryGraphModel = { nodes: [], edges: [], requirements: [], requirementLinks: [], scenarios: [], scenarioLinks: [], unlinkedCount: 0 };
const unfiltered = { hiddenStrengths: [], hiddenResourceTypeNames: [], hiddenCriteria: [] };

describe('primaryAssetGraphFilterLines', () => {
  it('should say nothing of a graph nothing narrows', () => {
    expect(primaryAssetGraphFilterLines(unfiltered)).toEqual([]);
  });

  it('should say the strengths and resource types hidden and the criteria left', () => {
    const lines = primaryAssetGraphFilterLines({ hiddenStrengths: ['unknown'], hiddenResourceTypeNames: ['Personal data', 'No type'], hiddenCriteria: ['availability'] });

    expect(lines).toEqual([
      expect.stringMatching(/^Strengths faded: .+/),
      'Resource types hidden: Personal data, No type',
      'Requirements protecting: Confidentiality, Integrity',
    ]);
  });
});

describe('primaryAssetGraphImageCaption', () => {
  it('should title the graph by what it draws, and name the requirement of its own page', () => {
    expect(primaryAssetGraphImageCaption(empty, { filters: [] }).title).toBe('Dependencies between primary assets');
    expect(primaryAssetGraphImageCaption(empty, { requirementName: 'Resilience', filters: [] }).title).toBe('Dependencies behind Resilience');
  });

  it('should write the filters on one line under the totals', () => {
    const caption = primaryAssetGraphImageCaption(empty, { filters: ['Depth of 2 levels', 'Runs through Personal data'] });

    expect(caption.lines).toEqual(['0 primary assets · 0 links', 'Depth of 2 levels · Runs through Personal data']);
  });

  it('should leave the filter line out when there is none', () => {
    expect(primaryAssetGraphImageCaption(empty, { filters: [] }).lines).toHaveLength(1);
  });
});
