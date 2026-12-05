import { organizationCountries, organizations } from '../../modules/organizations/schema';
import { acmeOrganizations, tarnwickOrganizations } from '../data/organizations';
import { registerPlatformSeed } from '../platform-seed-registry';

registerPlatformSeed('organizations', async ({ db }) => {
  for (const scopes of [acmeOrganizations, tarnwickOrganizations]) {
    await db.insert(organizations).values(scopes.map(({ countryIds: _countryIds, ...scope }) => scope));
    await db.insert(organizationCountries).values(scopes.flatMap((scope) =>
      scope.countryIds.map((countryId) => ({ organizationId: scope.id, countryId, tenantId: scope.tenantId }))));
  }
});
