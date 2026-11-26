import { describe, expect, it } from 'vitest';
import { LEAST_LIST_HEIGHT, resizedGraphGrowth, resizedListHeight } from './primary-asset-section-utils';

describe('section resizing', () => {
  it('should move the list edge by the drag, never under its least height', () => {
    expect(resizedListHeight(500, 120)).toBe(620);
    expect(resizedListHeight(500, -400)).toBe(LEAST_LIST_HEIGHT);
  });

  it('should only grow the graph', () => {
    expect(resizedGraphGrowth(100, 50)).toBe(150);
    expect(resizedGraphGrowth(100, -300)).toBe(0);
  });
});
