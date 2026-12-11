import { describe, expect, it } from 'vitest';
import { assetSourcedCounterparts } from './asset-sourced-counterparts';

const OPENAEV = { source: 'openaev', url: 'https://openaev.example.com' };
const repository = {
  source: 'openaev',
  sourceAssetId: 'repo-1',
  reportedCategoryId: 'source_code' as const,
  reportedName: 'OpenCTI-Platform/opencti',
  openaevTenantId: 'oa-tenant-1',
  openaevAssetIsEndpoint: false,
};

describe('assetSourcedCounterparts', () => {
  it('marks a repository OpenAEV reported, opening it on OpenAEV\'s asset page in its tenant', () => {
    const sourced = assetSourcedCounterparts([repository], [OPENAEV], { key: null, name: null, objectType: 'Asset' });
    expect(sourced.openaev).toEqual({
      key: 'repo-1',
      product: 'openaev',
      objectId: 'repo-1',
      objectType: 'Asset',
      objectName: 'OpenCTI-Platform/opencti',
      objectUrl: 'https://openaev.example.com/oa-tenant-1/admin/assets/repo-1',
      facts: [],
    });
    expect(sourced.opencti).toBeUndefined();
  });

  it('opens an OpenAEV endpoint on its endpoint page, keyed by its hostname', () => {
    const endpoint = { ...repository, sourceAssetId: 'ep-1', reportedCategoryId: 'host' as const, reportedName: null, openaevAssetIsEndpoint: true };
    const sourced = assetSourcedCounterparts([endpoint], [OPENAEV], { key: 'web-01', name: 'web-01', objectType: 'Asset' });
    expect(sourced.openaev?.objectUrl).toBe('https://openaev.example.com/oa-tenant-1/admin/assets/endpoints/ep-1');
    expect(sourced.openaev?.key).toBe('web-01');
    expect(sourced.openaev?.objectName).toBe('web-01');
  });

  it('marks nothing while OpenAEV has no URL or the connectors load, never a dead link', () => {
    expect(assetSourcedCounterparts([repository], [{ source: 'openaev', url: null }], { key: null, name: null, objectType: 'Asset' })).toEqual({});
    expect(assetSourcedCounterparts([repository], undefined, { key: null, name: null, objectType: 'Asset' })).toEqual({});
  });

  it('marks nothing for an asset no XTM product reported', () => {
    const defender = { ...repository, source: 'microsoft_graph' };
    expect(assetSourcedCounterparts([defender], [OPENAEV, { source: 'microsoft_graph', url: 'https://security.microsoft.com' }], { key: null, name: null, objectType: 'Asset' })).toEqual({});
  });
});
