import { describe, expect, it } from 'vitest';
import { CROWDED_NODE_COUNT, labelDetail } from './column-graph-paint';

describe('labelDetail', () => {
  it('draws every caption line of a graph that is not crowded, at any zoom', () => {
    expect(labelDetail(0.3, CROWDED_NODE_COUNT)).toEqual({ names: true, types: true });
  });

  it('draws the names of a crowded graph from the zoom where they read, and the types closer still', () => {
    const crowded = CROWDED_NODE_COUNT + 1;

    expect(labelDetail(0.5, crowded)).toEqual({ names: false, types: false });
    expect(labelDetail(0.8, crowded)).toEqual({ names: true, types: false });
    expect(labelDetail(1, crowded)).toEqual({ names: true, types: true });
  });
});
