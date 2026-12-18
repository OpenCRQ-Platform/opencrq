import { describe, expect, it } from 'vitest';
import { endpointSourceLinks } from './endpoint-source-utils';

const OPENAEV = 'https://openaev.example';
const checkedAt = new Date('2026-11-26T09:00:00Z');

const openaevAsset = { assetId: 'asset-1', openaevTenantId: 'oaev-tenant', isEndpoint: true };

const check = (overrides: Partial<{ link: string | null, injectGone: boolean, checkName: string }> = {}) => ({
  checkName: 'tls-pqc',
  checkedAt,
  link: 'https://openaev.example/oaev-tenant/admin/atomic_testings/inject-1',
  openaevAssetId: 'asset-1',
  openaevTenantId: 'oaev-tenant',
  openaevAssetIsEndpoint: true,
  injectGone: false,
  ...overrides,
});

describe('endpointSourceLinks', () => {
  it('should open the result the verdict carries', () => {
    expect(endpointSourceLinks(OPENAEV, { openaevAsset, checks: [check()] })).toEqual({
      asset: 'https://openaev.example/oaev-tenant/admin/assets/endpoints/asset-1',
      test: { href: 'https://openaev.example/oaev-tenant/admin/atomic_testings/inject-1', checkedAt },
    });
  });

  it('should show no test link when the verdict carries none or one that is not a web address', () => {
    expect(endpointSourceLinks(OPENAEV, { openaevAsset, checks: [check({ link: null })] }).test).toBeNull();
    expect(endpointSourceLinks(OPENAEV, { openaevAsset, checks: [check({ link: 'javascript:alert(1)' })] }).test).toBeNull();
  });

  it('should leave the asset link alone once a relaunch deleted the test', () => {
    expect(endpointSourceLinks(OPENAEV, { openaevAsset, checks: [check({ injectGone: true })] })).toEqual({
      asset: 'https://openaev.example/oaev-tenant/admin/assets/endpoints/asset-1',
      test: null,
    });
  });

  it('should fall back to the verdict\'s asset for a gone test when the endpoint has no OpenAEV asset of its own', () => {
    expect(endpointSourceLinks(OPENAEV, { openaevAsset: null, checks: [check({ injectGone: true })] })).toEqual({
      asset: 'https://openaev.example/oaev-tenant/admin/assets/endpoints/asset-1',
      test: null,
    });
  });

  it('should give an untested endpoint the asset link only', () => {
    expect(endpointSourceLinks(OPENAEV, { openaevAsset, checks: [check({ checkName: 'other-check' })] })).toEqual({
      asset: 'https://openaev.example/oaev-tenant/admin/assets/endpoints/asset-1',
      test: null,
    });
  });

  it('should give no asset link for an OpenAEV asset that is not an endpoint', () => {
    expect(endpointSourceLinks(OPENAEV, { openaevAsset: { ...openaevAsset, isEndpoint: false }, checks: [] }).asset).toBeNull();
  });

  it('should build no asset link while OpenAEV is not configured', () => {
    expect(endpointSourceLinks(null, { openaevAsset, checks: [check()] }).asset).toBeNull();
  });

  it('should build nothing for an endpoint the readout does not list', () => {
    expect(endpointSourceLinks(OPENAEV, undefined)).toEqual({ asset: null, test: null });
  });
});
