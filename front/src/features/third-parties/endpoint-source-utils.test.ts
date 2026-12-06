import { describe, expect, it } from 'vitest';
import { endpointSourceLinks } from './endpoint-source-utils';

const OPENAEV = 'https://openaev.example';
const checkedAt = new Date('2026-11-26T09:00:00Z');

const openaevAsset = { assetId: 'asset-1', openaevTenantId: 'oaev-tenant', isEndpoint: true };

const check = (overrides: Partial<{ simulationId: string | null, injectGone: boolean, checkName: string }> = {}) => ({
  checkName: 'tls-pqc',
  checkedAt,
  injectId: 'inject-1',
  simulationId: null,
  openaevAssetId: 'asset-1',
  openaevTenantId: 'oaev-tenant',
  openaevAssetIsEndpoint: true,
  injectGone: false,
  ...overrides,
});

describe('endpointSourceLinks', () => {
  it('should open an atomic testing when the verdict comes from no simulation', () => {
    expect(endpointSourceLinks(OPENAEV, { openaevAsset, checks: [check()] })).toEqual({
      asset: 'https://openaev.example/oaev-tenant/admin/assets/endpoints/asset-1',
      test: { href: 'https://openaev.example/oaev-tenant/admin/atomic_testings/inject-1/findings', checkedAt },
    });
  });

  it('should open the inject within its simulation when the verdict has a simulation id', () => {
    expect(endpointSourceLinks(OPENAEV, { openaevAsset, checks: [check({ simulationId: 'sim-1' })] }).test).toEqual({
      href: 'https://openaev.example/oaev-tenant/admin/simulations/sim-1/injects/inject-1/findings',
      checkedAt,
    });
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

  it('should build nothing while OpenAEV is not configured', () => {
    expect(endpointSourceLinks(null, { openaevAsset, checks: [check()] })).toEqual({ asset: null, test: null });
  });

  it('should build nothing for an endpoint the readout does not list', () => {
    expect(endpointSourceLinks(OPENAEV, undefined)).toEqual({ asset: null, test: null });
  });
});
