import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TELEMETRY_PAGES } from '@app/utils/telemetry-pages';
import { describe, expect, it } from 'vitest';

const routeTree = readFileSync(resolve(process.cwd(), 'src/routeTree.gen.ts'), 'utf8');

const routerPages = (): Array<string> => {
  const start = routeTree.indexOf('export interface FileRoutesByFullPath {');
  const end = routeTree.indexOf('\n}', start);
  return [...routeTree.slice(start, end).matchAll(/^\s*'([^']+)':/gm)].map(([, path]) => path);
};

describe('TELEMETRY_PAGES', () => {
  it('should hold exactly the routes of the router, so a new page is counted and a removed one refused', () => {
    expect([...TELEMETRY_PAGES].sort()).toEqual([...new Set(routerPages())].sort());
  });

  it('should name no value of a parameter', () => {
    for (const page of TELEMETRY_PAGES) {
      expect(page).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    }
  });
});
