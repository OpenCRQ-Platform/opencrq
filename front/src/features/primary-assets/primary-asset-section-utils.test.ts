import { describe, expect, it } from 'vitest';
import { resizedGraphGrowth } from './primary-asset-section-utils';

describe('section resizing', () => {
  it('should only grow the graph', () => {
    expect(resizedGraphGrowth(100, 50)).toBe(150);
    expect(resizedGraphGrowth(100, -300)).toBe(0);
  });
});
