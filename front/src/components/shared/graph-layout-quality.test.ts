import { describe, expect, it } from 'vitest';
import type { QualityNode } from './graph-layout-quality';
import { layoutQuality } from './graph-layout-quality';

const node = (id: string, x: number, y: number, label?: { dy: number, halfWidth: number, halfHeight: number }): QualityNode => ({
  id,
  body: { x, y, halfWidth: 10, halfHeight: 10 },
  label: label === undefined ? undefined : { x, y: y + label.dy, halfWidth: label.halfWidth, halfHeight: label.halfHeight },
});

describe('layoutQuality', () => {
  it('counts nothing for an empty drawing', () => {
    expect(layoutQuality([], [])).toEqual({ overlaps: 0, crossings: 0, width: 0, height: 0 });
  });

  it('counts a pair of bodies that overlap, and not a pair that merely touch', () => {
    expect(layoutQuality([node('a', 0, 0), node('b', 15, 0)], []).overlaps).toBe(1);
    expect(layoutQuality([node('a', 0, 0), node('b', 20, 0)], []).overlaps).toBe(0);
  });

  it('counts the name of one node lying over the body of another', () => {
    const under = node('a', 0, 0, { dy: 25, halfWidth: 40, halfHeight: 8 });
    const crowded = node('b', 30, 30);

    expect(layoutQuality([under, crowded], []).overlaps).toBe(1);
  });

  it('counts a pair of nodes once however many of their boxes overlap', () => {
    const first = node('a', 0, 0, { dy: 12, halfWidth: 20, halfHeight: 8 });
    const second = node('b', 5, 5, { dy: 12, halfWidth: 20, halfHeight: 8 });

    expect(layoutQuality([first, second], []).overlaps).toBe(1);
  });

  it('counts two links that cross in their middle', () => {
    const nodes = [node('a', 0, 0), node('b', 100, 100), node('c', 0, 100), node('d', 100, 0)];

    expect(layoutQuality(nodes, [{ source: 'a', target: 'b' }, { source: 'c', target: 'd' }]).crossings).toBe(1);
  });

  it('does not count links that share a node, run apart or only meet at an end', () => {
    const nodes = [node('a', 0, 0), node('b', 100, 100), node('c', 200, 0), node('d', 0, 200)];

    const shared = layoutQuality(nodes, [{ source: 'a', target: 'b' }, { source: 'b', target: 'c' }]);
    const apart = layoutQuality(nodes, [{ source: 'a', target: 'c' }, { source: 'd', target: 'b' }]);

    expect(shared.crossings).toBe(0);
    expect(apart.crossings).toBe(0);
  });

  it('ignores a link to a node the drawing does not hold', () => {
    expect(layoutQuality([node('a', 0, 0), node('b', 100, 0)], [{ source: 'a', target: 'ghost' }]).crossings).toBe(0);
  });

  it('measures the box holding the bodies and the names', () => {
    const quality = layoutQuality([node('a', 0, 0, { dy: 30, halfWidth: 50, halfHeight: 5 }), node('b', 200, 100)], []);

    expect(quality.width).toBe(260);
    expect(quality.height).toBe(120);
  });
});
