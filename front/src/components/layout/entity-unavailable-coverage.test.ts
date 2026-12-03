import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A route throwing `notFound()` without a `notFoundComponent` shows the full-screen not-found
 * state, without the app layout, or crashes, as some routes with tabs did. Each route below has a
 * reason of its own not to show `EntityUnavailable`.
 */
const WITHOUT_ENTITY_UNAVAILABLE = [
  // The missing entity is the signed-in user, not one reached from a list.
  'routes/_auth/$tenantId/{-$organizationId}/profile.tsx',
  // A first segment that cannot be a tenant id is a mistyped page, decided above the app layout.
  'routes/_auth/$tenantId/route.tsx',
];

/**
 * A loader reads what its address names with `readByAddress(trpcClient.…)`, or a malformed value
 * ends on the error screen instead of the not-found path. Each read below, by route and procedure,
 * has a reason of its own not to.
 */
const ADDRESS_READS_WITHOUT_READ_BY_ADDRESS = [
  // The route's beforeLoad turns away a value this read could not serve.
  'routes/_auth/$tenantId/{-$organizationId}/integrations/connectors/$connectorSlug/route.tsx: connectors.getConnector',
  'routes/_auth/$tenantId/{-$organizationId}/settings/jobs/kinds/$jobKind/route.tsx: jobs.getJobKind',
  // Its only address input is the tenant, which the tenant route answers for before this one renders.
  'routes/_auth/$tenantId/{-$organizationId}/profile.tsx: tenants.getTenantUserProfile',
  // Runs once the user it names has been found.
  'routes/_auth/$tenantId/{-$organizationId}/settings/security/users/$userId.tsx: tenants.getTenantUserProfile',
  // Its failure is tolerated: the page then words the threat as not found.
  'routes/_auth/$tenantId/{-$organizationId}/threat-center/threats/$threatId.tsx: threats.isHidden',
];

const SRC = resolve(process.cwd(), 'src');
const ROUTES = join(SRC, 'routes');
const THROWS_NOT_FOUND = /\bnotFound\(\)/;
const CLIENT_READ = /(readByAddress\()?trpcClient\.([\w.]+)\.query\(([^)]*)\)/g;
// The query cache toasts a refused input before `readByAddress` could catch it: never an address read.
const CACHED_READ = /context\.trpc\.([\w.]+)\.queryOptions\(([^)]*)\)/g;
const DECLARES_NOT_FOUND_COMPONENT = /\bnotFoundComponent\s*:/;

const routePath = (path: string): string => relative(SRC, path).split(sep).join('/');

const listRouteFiles = (dir: string): Array<string> => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) {
    return listRouteFiles(path);
  }
  return entry.name.endsWith('.tsx') && !entry.name.includes('.test.') ? [path] : [];
});

const routesThrowingWithoutComponent = (): Array<string> => listRouteFiles(ROUTES)
  .filter((path) => {
    const source = readFileSync(path, 'utf8');
    return THROWS_NOT_FOUND.test(source) && !DECLARES_NOT_FOUND_COMPONENT.test(source);
  })
  .map(routePath)
  .sort();

/** Whether a call's argument comes from the address: it names `params`, or a `const` the file derives from it. */
const readsAddress = (argument: string, source: string): boolean => /\bparams\./.test(argument)
  || [...argument.matchAll(/\b[A-Za-z_]\w*\b/g)]
    .some(([name]) => new RegExp(`\\bconst ${name}\\s*=[^;]*\\bparams\\.`).test(source));

/** The procedures a route file reads by its address outside `readByAddress(trpcClient.…)`. */
const addressReadsOutsideReadByAddress = (source: string): Array<string> => [
  ...[...source.matchAll(CLIENT_READ)].filter(([, wrapped]) => !wrapped).map(([, , procedure, argument]) => ({ procedure, argument })),
  ...[...source.matchAll(CACHED_READ)].map(([, procedure, argument]) => ({ procedure, argument })),
]
  .filter(({ argument }) => readsAddress(argument, source))
  .map(({ procedure }) => procedure);

const routeAddressReadsOutsideReadByAddress = (): Array<string> => listRouteFiles(ROUTES)
  .flatMap((path) => addressReadsOutsideReadByAddress(readFileSync(path, 'utf8')).map((procedure) => `${routePath(path)}: ${procedure}`))
  .sort();

describe('EntityUnavailable coverage', () => {
  it('should give every route throwing notFound() a notFoundComponent, but the allowlisted ones', () => {
    expect(routesThrowingWithoutComponent()).toEqual([...WITHOUT_ENTITY_UNAVAILABLE].sort());
  });

  it('should read what the address names through readByAddress, but the allowlisted reads', () => {
    expect(routeAddressReadsOutsideReadByAddress()).toEqual([...ADDRESS_READS_WITHOUT_READ_BY_ADDRESS].sort());
  });
});

describe('addressReadsOutsideReadByAddress', () => {
  it('should find a read of the address, directly or through a const derived from it', () => {
    expect(addressReadsOutsideReadByAddress(`
      const a = await trpcClient.x.getA.query({ id: params.aId });
      const source = parse(params.slug);
      const b = await trpcClient.x.getB.query({ source });
      const c = await context.queryClient.query(context.trpc.x.getC.queryOptions({ id: params.cId }));
    `)).toEqual(['x.getA', 'x.getB', 'x.getC']);
  });

  it('should leave out a wrapped read, and one that does not read the address', () => {
    expect(addressReadsOutsideReadByAddress(`
      const a = await readByAddress(trpcClient.x.getA.query({ id: params.aId }));
      const me = await trpcClient.getMe.query();
      const b = await trpcClient.x.getB.query({ id: me.id });
      const c = await context.queryClient.query(context.trpc.x.getC.queryOptions());
    `)).toEqual([]);
  });
});
