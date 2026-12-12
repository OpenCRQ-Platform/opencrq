import { describe, expect, it } from 'vitest';
import type { AssetCategory } from './constants';
import type { AssetObservation } from './types';
import type { DedupeAsset } from './dedupe-plan';
import { planAssetDedupe } from './dedupe-plan';

let seq = 0;

const observation = (overrides: Partial<AssetObservation> & { source: string, sourceAssetId: string, reportedCategoryId: AssetCategory }): AssetObservation => ({
  id: `obs-${seq++}`,
  connectorId: `connector-${overrides.source}`,
  origin: 'connector',
  reportedName: null,
  reportedSubcategoryId: null,
  reportedDescription: null,
  reportedExposure: 'unknown',
  reportedCriticality: 'unknown',
  externalReference: null,
  reportedUrl: null,
  reportedLinkedPerson: null,
  firstSeenAt: null,
  lastSeenAt: null,
  sourceLastActivityAt: new Date(0),
  ...overrides,
});

const asset = (id: string, day: number, connectorObserved: boolean, observations: Array<AssetObservation>): DedupeAsset => ({
  id, createdAt: new Date(Date.UTC(2026, 10, day)), connectorObserved, observations,
});

describe('planAssetDedupe (opencrq #767)', () => {
  it('folds the pushed copy of a web application into the older OpenAEV asset', () => {
    const plan = planAssetDedupe([
      asset('pushed', 30, false, [observation({ source: 'xtm_one', sourceAssetId: 'xtm_one:1', origin: 'xtm_one', connectorId: null, reportedCategoryId: 'web_application', reportedName: 'kibana.acme.io', reportedUrl: 'https://kibana.acme.io' })]),
      asset('openaev', 21, true, [observation({ source: 'openaev', sourceAssetId: 'oaev-1', reportedCategoryId: 'web_application', reportedName: 'kibana.acme.io' })]),
    ]);

    expect(plan).toEqual([{ survivorId: 'openaev', duplicateIds: ['pushed'] }]);
  });

  it('keeps a connector-observed asset as survivor even when a pushed-only one is older', () => {
    const plan = planAssetDedupe([
      asset('pushed', 1, false, [observation({ source: 'xtm_one', sourceAssetId: 'xtm_one:2', origin: 'xtm_one', connectorId: null, reportedCategoryId: 'source_code', reportedName: 'acme/platform: ci' })]),
      asset('openaev', 21, true, [observation({ source: 'openaev', sourceAssetId: 'oaev-2', reportedCategoryId: 'source_code', reportedName: 'Acme/platform: CI' })]),
    ]);

    expect(plan).toEqual([{ survivorId: 'openaev', duplicateIds: ['pushed'] }]);
  });

  it('plans nothing for assets nothing joins, and nothing on a second run', () => {
    const assets = [
      asset('a', 1, true, [observation({ source: 'openaev', sourceAssetId: 'a', reportedCategoryId: 'web_application', reportedName: 'a.acme.io' })]),
      asset('b', 2, true, [observation({ source: 'openaev', sourceAssetId: 'b', reportedCategoryId: 'web_application', reportedName: 'b.acme.io' })]),
    ];

    expect(planAssetDedupe(assets)).toEqual([]);
  });

  it('joins three copies into one survivor', () => {
    const name = (id: string, source: string) => observation({ source, sourceAssetId: id, reportedCategoryId: 'web_application', reportedName: 'app.acme.io' });
    const plan = planAssetDedupe([
      asset('c', 3, false, [name('c', 'xtm_one')]),
      asset('a', 1, true, [name('a', 'openaev')]),
      asset('b', 2, true, [name('b', 'other')]),
    ]);

    expect(plan).toEqual([{ survivorId: 'a', duplicateIds: ['b', 'c'] }]);
  });
});
