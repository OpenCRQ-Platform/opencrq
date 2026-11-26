import { describe, expect, it } from 'vitest';
import { emptyKindOf } from './column-graph-notice-utils';

const base = { givenCount: 0, drawnCount: 0, fadedCount: 0, activeFilters: 0 };

describe('emptyKindOf', () => {
  it('says nothing to draw when no node was given and no filter is on', () => {
    expect(emptyKindOf(base)).toBe('empty');
  });

  it('says filtered when no node was given and a filter is on', () => {
    expect(emptyKindOf({ ...base, activeFilters: 2 })).toBe('filtered');
  });

  it('says hidden when every node given was hidden, whatever the filters', () => {
    expect(emptyKindOf({ ...base, givenCount: 4, activeFilters: 1 })).toBe('hidden');
  });

  it('says filtered when a filter fades every drawn node', () => {
    expect(emptyKindOf({ givenCount: 3, drawnCount: 3, fadedCount: 3, activeFilters: 1 })).toBe('filtered');
  });

  it('says nothing while a drawn node stays in full ink', () => {
    expect(emptyKindOf({ givenCount: 3, drawnCount: 3, fadedCount: 2, activeFilters: 1 })).toBeNull();
  });

  it('does not call a faded drawing filtered when no filter is on', () => {
    expect(emptyKindOf({ givenCount: 3, drawnCount: 3, fadedCount: 3, activeFilters: 0 })).toBeNull();
  });
});
