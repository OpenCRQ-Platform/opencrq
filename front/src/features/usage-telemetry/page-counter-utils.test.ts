import { PAGE_BATCH_MAX_OPENS_PER_PAGE, PAGE_BATCH_MAX_PAGES, TELEMETRY_PAGES } from '@app/utils/telemetry-pages';
import { describe, expect, it } from 'vitest';
import { createPageCounter, pageOfMatches, withoutTrailingSlash } from './page-counter-utils';

describe('createPageCounter', () => {
  it('should count a page once per open, with a row per page', () => {
    const counter = createPageCounter();
    counter.add('/platform');
    counter.add('/platform/security');
    counter.add('/platform');

    expect(counter.take()).toEqual([{ page: '/platform', count: 2 }, { page: '/platform/security', count: 1 }]);
    expect(counter.take()).toEqual([]);
  });

  it('should leave what a batch cannot hold for the next one', () => {
    const counter = createPageCounter();
    for (let open = 0; open < PAGE_BATCH_MAX_OPENS_PER_PAGE + 5; open += 1) {
      counter.add('/platform');
    }

    expect(counter.take()).toEqual([{ page: '/platform', count: PAGE_BATCH_MAX_OPENS_PER_PAGE }]);
    expect(counter.take()).toEqual([{ page: '/platform', count: 5 }]);
  });

  it('should cap the pages of a batch', () => {
    const counter = createPageCounter();
    TELEMETRY_PAGES.forEach((page) => counter.add(page));

    expect(counter.take()).toHaveLength(PAGE_BATCH_MAX_PAGES);
    expect(counter.take().length).toBeGreaterThan(0);
  });

  it('should forget everything it holds when cleared', () => {
    const counter = createPageCounter();
    counter.add('/platform');
    counter.clear();

    expect(counter.take()).toEqual([]);
  });
});

describe('withoutTrailingSlash', () => {
  it('should read a page with and without its trailing slash as one', () => {
    expect(withoutTrailingSlash('/a/b/')).toBe('/a/b');
    expect(withoutTrailingSlash('/a/b')).toBe('/a/b');
    expect(withoutTrailingSlash('/')).toBe('/');
  });
});

describe('pageOfMatches', () => {
  it('should name the deepest match by its route, parameters unvalued', () => {
    expect(pageOfMatches([
      { fullPath: '/$tenantId' },
      { fullPath: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/overview' },
    ])).toBe('/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/overview');
  });

  it('should name an index route as its layout, without the slash the router gives it', () => {
    expect(pageOfMatches([{ fullPath: '/platform/security/' }])).toBe('/platform/security');
    expect(pageOfMatches([{ fullPath: '/$tenantId/{-$organizationId}/' }])).toBe('/$tenantId/{-$organizationId}');
  });

  it('should ignore a page outside the closed list', () => {
    expect(pageOfMatches([{ fullPath: '/not-a-page' }])).toBeUndefined();
    expect(pageOfMatches([])).toBeUndefined();
  });
});
