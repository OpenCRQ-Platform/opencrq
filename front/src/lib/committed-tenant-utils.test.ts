import { describe, expect, it } from 'vitest';
import { getTenantIdFromMatches, isPlatformScope } from './committed-tenant-utils';

describe('getTenantIdFromMatches', () => {
  it('returns null when there are no matches', () => {
    expect(getTenantIdFromMatches([])).toBeNull();
  });

  it('returns the tenant id carried by the leaf match', () => {
    const matches = [
      { routeId: '__root__', params: {} },
      { routeId: '/_auth/$tenantId', params: { tenantId: 'tenant-1' } },
      { routeId: '/_auth/$tenantId/organizations', params: { tenantId: 'tenant-1' } },
    ];

    expect(getTenantIdFromMatches(matches)).toBe('tenant-1');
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
      { routeId: '/_auth/$tenantId', params: { tenantId: 'tenant-1' } },
      { routeId: '/_auth/$tenantId/{-$organizationId}/settings/security/users', params: { tenantId: 'tenant-1' }, context: { securityScope: 'platform' } },
    ];

    expect(getTenantIdFromMatches(matches)).toBe('tenant-1');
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
