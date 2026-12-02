import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TELEMETRY_PAGES } from '@app/utils/telemetry-pages';
import { describe, expect, it } from 'vitest';
import { withoutTrailingSlash } from './page-counter-utils';

const routeTree = readFileSync(resolve(process.cwd(), 'src/routeTree.gen.ts'), 'utf8');

// The tracker is mounted under `_auth`, so a route beside it is never sent.
const OUTSIDE_AUTH = ['/join/$token', '/login'];

const routerPages = (): Array<string> => {
  const start = routeTree.indexOf('export interface FileRoutesByFullPath {');
  const end = routeTree.indexOf('\n}', start);
  return [...routeTree.slice(start, end).matchAll(/^\s*'([^']+)':/gm)].map(([, path]) => path);
};

describe('TELEMETRY_PAGES', () => {
  it('should hold exactly the routes of the router under the signed-in layout, an index and its layout as one page, so a new page is counted and a removed one refused', () => {
    const signedInPages = routerPages().map(withoutTrailingSlash).filter((page) => !OUTSIDE_AUTH.includes(page));

    expect([...TELEMETRY_PAGES].sort()).toEqual([...new Set(signedInPages)].sort());
  });

  it('should name the routes outside the signed-in layout, which the router still has', () => {
    expect(OUTSIDE_AUTH.every((page) => routerPages().includes(page))).toBe(true);
  });

  it('should end no page with a slash', () => {
    expect(TELEMETRY_PAGES.filter((page) => page.length > 1 && page.endsWith('/'))).toEqual([]);
  });

  it('should name no value of a parameter', () => {
    for (const page of TELEMETRY_PAGES) {
      expect(page).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    }
  });
});
