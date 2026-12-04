import { describe, expect, it } from 'vitest';
import { getTenantIdFromMatches, isPlatformScope, looksLikeTenantId } from './committed-tenant-utils';

describe('getTenantIdFromMatches', () => {
  it('returns null when there are no matches', () => {
    expect(getTenantIdFromMatches([])).toBeNull();
  });

  it('returns the tenant id carried by the leaf match', () => {
    const matches = [
      { routeId: '__root__', params: {} },
      { routeId: '/_auth/$tenantId', params: { tenantId: '01a00000-0000-7000-8000-000000000001' } },
      { routeId: '/_auth/$tenantId/organizations', params: { tenantId: '01a00000-0000-7000-8000-000000000001' } },
    ];

    expect(getTenantIdFromMatches(matches)).toBe('01a00000-0000-7000-8000-000000000001');
  });

  it('returns null when the tenant segment is not a tenant id', () => {
    for (const tenantId of ['not-a-uuid', '\u0000', '']) {
      expect(getTenantIdFromMatches([{ routeId: '/_auth/$tenantId', params: { tenantId } }])).toBeNull();
    }
  });

  it('returns null on a route with no tenant segment', () => {
    const matches = [
      { routeId: '__root__', params: {} },
      { routeId: '/_auth/platform', params: {} },
    ];

    expect(getTenantIdFromMatches(matches)).toBeNull();
  });

  it('keeps the tenant on the platform scope of a tenant\'s Security section', () => {
    const matches = [
      { routeId: '__root__', params: {} },
      { routeId: '/_auth/$tenantId', params: { tenantId: '01a00000-0000-7000-8000-000000000001' } },
      { routeId: '/_auth/$tenantId/{-$organizationId}/settings/security/users', params: { tenantId: '01a00000-0000-7000-8000-000000000001' }, context: { securityScope: 'platform' } },
    ];

    expect(getTenantIdFromMatches(matches)).toBe('01a00000-0000-7000-8000-000000000001');
  });
});

describe('isPlatformScope', () => {
  it('is false with no route id', () => {
    expect(isPlatformScope(undefined)).toBe(false);
  });

  it('is true under the tenant-less platform surface', () => {
    expect(isPlatformScope('/_auth/platform/security/users')).toBe(true);
  });

  it('is false on a tenant\'s Security section, whatever its scope', () => {
    expect(isPlatformScope('/_auth/$tenantId/{-$organizationId}/settings/security/roles')).toBe(false);
  });

  it('is false on an ordinary tenant route', () => {
    expect(isPlatformScope('/_auth/$tenantId/{-$organizationId}/risk-scenarios')).toBe(false);
  });
});

describe('looksLikeTenantId', () => {
  it('reads a tenant id, whole or damaged, as one', () => {
    for (const segment of ['01a043da-ff47-72c2-aaa4-7da56d85c83e', '01a043da-ff47', '01a043da', '01a043da-', '01A043DA-FF47-72C2']) {
      expect(looksLikeTenantId(segment)).toBe(true);
    }
  });

  it('reads a mistyped page as no tenant id', () => {
    for (const segment of [
      'settingz', 'cafe', 'page2', '404', '7', '2026', 'e2e', '01a043d', '01a043da0', '-01a043da',
      '01a043da-ff47-72c2-aaa4-7da56d85c83g', '\u0000', '',
    ]) {
      expect(looksLikeTenantId(segment)).toBe(false);
    }
  });
});
