import { PAGE_BATCH_MAX_OPENS_PER_PAGE } from '@app/utils';
import { describe, expect, it } from 'vitest';
import { boundedPageOpens } from './page-opens';

describe('boundedPageOpens', () => {
  it('should fold a page named twice into one row', () => {
    expect(boundedPageOpens([{ page: '/a', count: 2 }, { page: '/b', count: 1 }, { page: '/a', count: 3 }]))
      .toEqual([{ page: '/a', count: 5 }, { page: '/b', count: 1 }]);
  });

  it('should add at most the cap to a page', () => {
    expect(boundedPageOpens([{ page: '/a', count: 1_000_000 }, { page: '/a', count: 1_000_000 }]))
      .toEqual([{ page: '/a', count: PAGE_BATCH_MAX_OPENS_PER_PAGE }]);
  });
});
