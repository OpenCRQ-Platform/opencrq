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
  // An unknown tenant is decided above the app layout, so there is no layout to show the state in.
  'routes/_auth/$tenantId/route.tsx',
];

const SRC = resolve(process.cwd(), 'src');
const ROUTES = join(SRC, 'routes');
const THROWS_NOT_FOUND = /\bnotFound\(\)/;
const DECLARES_NOT_FOUND_COMPONENT = /\bnotFoundComponent\s*:/;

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
  .map((path) => relative(SRC, path).split(sep).join('/'))
  .sort();

describe('EntityUnavailable coverage', () => {
  it('should give every route throwing notFound() a notFoundComponent, but the allowlisted ones', () => {
    expect(routesThrowingWithoutComponent()).toEqual([...WITHOUT_ENTITY_UNAVAILABLE].sort());
  });
});
