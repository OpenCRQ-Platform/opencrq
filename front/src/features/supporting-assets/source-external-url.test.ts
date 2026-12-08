import { describe, expect, it } from 'vitest';
import { sourceExternalUrl } from './source-external-url';

describe('sourceExternalUrl', () => {
  it('builds a Microsoft Defender machine link off a base URL that already ends with a slash', () => {
    expect(sourceExternalUrl('microsoft_graph', 'device-1', 'https://security.microsoft.com/', 'host'))
      .toBe('https://security.microsoft.com/machines/v2/device-1/overview');
  });

  it('opens an OpenAEV endpoint on its page, in the OpenAEV tenant it was synchronised from', () => {
    expect(sourceExternalUrl('openaev', 'asset-1', 'https://openaev.example.com', 'host', { openaevTenantId: 'oa-tenant-1', openaevAssetIsEndpoint: true }))
      .toBe('https://openaev.example.com/oa-tenant-1/admin/assets/endpoints/asset-1');
  });

  it('opens an OpenAEV asset that is not an endpoint (a repository) on the generic asset page, in its tenant', () => {
    expect(sourceExternalUrl('openaev', 'repo-1', 'https://openaev.example.com', 'source_code', { openaevTenantId: 'oa-tenant-1', openaevAssetIsEndpoint: false }))
      .toBe('https://openaev.example.com/oa-tenant-1/admin/assets/repo-1');
  });

  it('opens an OpenAEV asset of unknown kind on the generic asset page, which opens every kind', () => {
    expect(sourceExternalUrl('openaev', 'asset-1', 'https://openaev.example.com/', 'host'))
      .toBe('https://openaev.example.com/admin/assets/asset-1');
  });

  it('builds no OpenAEV link while OpenAEV has no base URL', () => {
    expect(sourceExternalUrl('openaev', 'repo-1', null, 'source_code', { openaevTenantId: 'oa-tenant-1', openaevAssetIsEndpoint: false })).toBeNull();
  });

  it('opens an identity on Defender\'s identity page, keyed by its Entra object id', () => {
    expect(sourceExternalUrl('microsoft_graph', 'd48b511b-87fd-4830-83a3-5a49fa0596c4', 'https://security.microsoft.com/', 'identity'))
      .toBe('https://security.microsoft.com/user?aad=d48b511b-87fd-4830-83a3-5a49fa0596c4&tab=overview');
  });

  it('opens an identity keyed by its SID on the same page, by that SID', () => {
    expect(sourceExternalUrl('microsoft_graph', 'sid:S-1-5-21-1-2-3-1001', 'https://security.microsoft.com/', 'identity'))
      .toBe('https://security.microsoft.com/user?sid=S-1-5-21-1-2-3-1001&tab=overview');
  });

  it('returns null when the connector has no base URL configured', () => {
    expect(sourceExternalUrl('microsoft_graph', 'device-1', null, 'host')).toBeNull();
  });

  it('returns null for a source with no known deep link, even with a base URL', () => {
    expect(sourceExternalUrl('drata', 'asset-1', 'https://drata.example.com', 'host')).toBeNull();
  });
});
