import { describe, expect, it } from 'vitest';
import type { OneOffTest } from './control-points-utils';
import { attachTargetsOf, controlPointRowId, misconfigurationRulesAgainst, oneOffTestLink } from './control-points-utils';

const BASE = 'https://openaev.example.com';

const oneOffTest = (overrides: Partial<OneOffTest> = {}): OneOffTest => ({
  injectId: 'inject-1',
  openaevTenantId: 'oaev-tenant',
  checkedAt: '2026-12-01T06:00:00.000Z',
  injectGone: false,
  assets: 1,
  passed: 1,
  failed: 0,
  skipped: 0,
  onlyAsset: { openaevAssetId: 'endpoint-1', openaevAssetIsEndpoint: true },
  ...overrides,
});

describe('attachTargetsOf', () => {
  it('should keep the control and the layers an injector reads', () => {
    const control = { externalId: 'DIT' };
    const layer = { externalId: 'DIT-PQC' };

    expect(attachTargetsOf(control, [layer])).toEqual([layer]);
  });
});

describe('controlPointRowId', () => {
  it('should tell apart one scenario measuring two capabilities', () => {
    expect(controlPointRowId({ id: 'point', capability: { id: 'layer' } })).not.toBe(controlPointRowId({ id: 'point', capability: { id: 'control' } }));
  });
});

describe('oneOffTestLink', () => {
  it('should open the atomic testing while OpenAEV still has it', () => {
    expect(oneOffTestLink(BASE, oneOffTest())).toBe(`${BASE}/oaev-tenant/admin/atomic_testings/inject-1/findings`);
  });

  it('should open the endpoint it tested once OpenAEV relaunched it', () => {
    expect(oneOffTestLink(BASE, oneOffTest({ injectGone: true }))).toBe(`${BASE}/oaev-tenant/admin/assets/endpoints/endpoint-1`);
  });

  it('should give no link for a relaunched test of several assets or of an asset that is no endpoint', () => {
    expect(oneOffTestLink(BASE, oneOffTest({ injectGone: true, onlyAsset: null }))).toBeNull();
    expect(oneOffTestLink(BASE, oneOffTest({ injectGone: true, onlyAsset: { openaevAssetId: 'group', openaevAssetIsEndpoint: false } }))).toBeNull();
  });

  it('should give no link when OpenAEV is not configured', () => {
    expect(oneOffTestLink(null, oneOffTest())).toBeNull();
  });
});

describe('misconfigurationRulesAgainst', () => {
  const rule = (name: string, overrides: Partial<{ type: string, enabled: boolean, capabilityId: string, misconfigurationKind: string | null }> = {}) => ({
    name, type: 'misconfiguration', enabled: true, capabilityId: 'layer', misconfigurationKind: 'no_tls13', ...overrides,
  });

  it('should keep the enabled misconfiguration rules of the capabilities, by kind then name', () => {
    const rules = [
      rule('b', { misconfigurationKind: 'no_tls13' }),
      rule('a', { misconfigurationKind: 'legacy_protocol' }),
      rule('disabled', { enabled: false }),
      rule('elsewhere', { capabilityId: 'other' }),
      rule('scenario', { type: 'openaev_scenario', misconfigurationKind: null }),
    ];

    expect(misconfigurationRulesAgainst(rules, ['control', 'layer']).map((kept) => kept.name)).toEqual(['a', 'b']);
  });
});
