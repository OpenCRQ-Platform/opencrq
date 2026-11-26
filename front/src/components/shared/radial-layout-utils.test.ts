import { describe, expect, it } from 'vitest';
import { boundsOf, freestAngle, layOutAroundCentres, namesRingRadius, radialRings, radialSpacing, SOURCE_ASPECT, sourceRingRadius } from './radial-layout-utils';

const BOX = { halfWidth: 100, above: 20, below: 40 };
const SPACING = { ringGap: 100, minArc: 50 };
const ORIGIN = { x: 0, y: 0 };

const link = (source: string, target: string) => ({ source, target });

const distanceFromOrigin = (placement: { x: number, y: number } | undefined): number => Math.hypot(placement?.x ?? 0, placement?.y ?? 0);

describe('sourceRingRadius', () => {
  it('keeps two centres side by side far enough for their names', () => {
    const radius = sourceRingRadius([0, Math.PI], [BOX, BOX], 10);

    expect(radius * 2).toBeGreaterThanOrEqual(200);
  });

  it('asks a wider ellipse less height than the circle it replaces', () => {
    const angles = [-Math.PI / 2, 0, Math.PI / 2, Math.PI];
    const circle = sourceRingRadius(angles, Array.from({ length: 4 }, () => BOX), 10);
    const ellipse = sourceRingRadius(angles, Array.from({ length: 4 }, () => BOX), 10, 3);

    expect(ellipse / 3).toBeLessThanOrEqual(circle);
  });

  it('needs only the height of a name for two centres one above the other', () => {
    const radius = sourceRingRadius([-Math.PI / 2, Math.PI / 2], [BOX, BOX], 10);

    expect(radius * 2).toBeGreaterThanOrEqual(60);
    expect(radius * 2).toBeLessThan(200);
  });
});

describe('namesRingRadius', () => {
  it('lays the names end to end along the circumference, each with a margin', () => {
    const radius = namesRingRadius(Array.from({ length: 5 }, () => BOX));

    expect(radius * Math.PI * 2).toBeCloseTo(5 * (200 + 16));
  });

  it('is zero for a single centre', () => {
    expect(namesRingRadius([BOX])).toBe(0);
  });

  it('opens an ellipse wider than the circle, whose circumference is shorter for the same width', () => {
    const boxes = Array.from({ length: 5 }, () => BOX);

    expect(namesRingRadius(boxes, 3)).toBeGreaterThan(namesRingRadius(boxes));
  });

  it('follows the widest name', () => {
    expect(namesRingRadius([BOX, { ...BOX, halfWidth: 300 }])).toBeGreaterThan(namesRingRadius([BOX, BOX]));
  });
});

describe('freestAngle', () => {
  it('places a ring label at the top when it is clear, else at the next clear point clockwise', () => {
    expect(freestAngle(100, [{ x: 100, y: 0 }], 4, 50)).toBeCloseTo(-Math.PI / 2);
    expect(freestAngle(100, [{ x: 0, y: -100 }], 4, 50)).toBeCloseTo(0);
  });

  it('falls back on the point furthest from every node when none is clear', () => {
    expect(freestAngle(100, [{ x: 0, y: -100 }, { x: 100, y: 0 }, { x: -100, y: 0 }], 4, 500)).toBeCloseTo(Math.PI / 2);
  });
});

describe('boundsOf', () => {
  it('is the rectangle holding every point, and nothing for none', () => {
    expect(boundsOf([{ x: -3, y: 4 }, { x: 5, y: -2 }])).toEqual({ minX: -3, maxX: 5, minY: -2, maxY: 4 });
    expect(boundsOf([])).toBeNull();
  });
});

describe('freestAngle within a drawing', () => {
  it('skips a point of the circle outside the drawing, though it is clear', () => {
    const drawing = { minX: -50, maxX: 50, minY: -20, maxY: 200 };

    expect(freestAngle(100, [], 4, 50)).toBeCloseTo(-Math.PI / 2);
    expect(freestAngle(100, [], 4, 50, drawing)).toBeCloseTo(Math.PI / 2);
  });

  it('falls back on the whole circle when none of it is inside', () => {
    expect(freestAngle(100, [], 4, 50, { minX: 0, maxX: 1, minY: 0, maxY: 1 })).toBeCloseTo(-Math.PI / 2);
  });
});

describe('radialRings', () => {
  it('spreads five centres on an ellipse wider than tall, their names clear of each other', () => {
    const boxes = new Map(['a', 'b', 'c', 'd', 'e'].map((id) => [id, BOX]));
    const entries = [...boxes.keys()].map((id) => ({ id, parentId: 'root', ring: 0 }));

    const { placements, radii } = radialRings('root', entries, 100, 50, 200, boxes);

    const centres = [...boxes.keys()].map((id) => placements.get(id) ?? { x: 0, y: 0 });
    const width = Math.max(...centres.map((centre) => Math.abs(centre.x)));
    const height = Math.max(...centres.map((centre) => Math.abs(centre.y)));
    expect(width).toBeGreaterThan(height * (SOURCE_ASPECT - 1));
    expect(radii[0]).toBeGreaterThanOrEqual(width);
    const overlapping = centres.some((first, index) => centres.slice(index + 1).some((second) =>
      Math.abs(first.x - second.x) < BOX.halfWidth * 2 && Math.abs(first.y - second.y) < BOX.above + BOX.below));
    expect(overlapping).toBe(false);
  });

  it('starts the outer rings beyond the ellipse of several centres', () => {
    const boxes = new Map(['a', 'b', 'c'].map((id) => [id, BOX]));
    const entries = [
      ...[...boxes.keys()].map((id) => ({ id, parentId: 'root', ring: 0 })),
      { id: 'x', parentId: 'a', ring: 1 },
    ];

    const { placements, radii } = radialRings('root', entries, 100, 50, 200, boxes);

    const reach = Math.max(...['a', 'b', 'c'].map((id) => distanceFromOrigin(placements.get(id))));
    expect(radii[1]).toBeGreaterThan(reach);
    expect(distanceFromOrigin(placements.get('x'))).toBeCloseTo(radii[1]);
  });

  it('puts the root at the origin and each entry on the ring of its distance', () => {
    const { placements, radii } = radialRings('root', [
      { id: 'a', parentId: 'root', ring: 1 },
      { id: 'b', parentId: 'a', ring: 2 },
    ], 100, 50);

    expect(placements.get('root')).toMatchObject({ ...ORIGIN, ring: 0 });
    expect(distanceFromOrigin(placements.get('a'))).toBeCloseTo(radii[1]);
    expect(distanceFromOrigin(placements.get('b'))).toBeCloseTo(radii[2]);
    expect(radii[2]).toBeGreaterThan(radii[1]);
  });

  it('gives a branch a sector proportional to the nodes hanging from it', () => {
    const { placements } = radialRings('root', [
      { id: 'big', parentId: 'root', ring: 1 },
      { id: 'big-1', parentId: 'big', ring: 2 },
      { id: 'big-2', parentId: 'big', ring: 2 },
      { id: 'big-3', parentId: 'big', ring: 2 },
      { id: 'small', parentId: 'root', ring: 1 },
    ], 100, 50);
    const angleOf = (id: string): number => placements.get(id)?.angle ?? 0;

    // A node further out needs a smaller angle: the branch of three weighs 1.5 against 1, so it takes 60% of the circle.
    expect(angleOf('big')).toBeCloseTo(-Math.PI / 2 + (Math.PI * 2 * 0.6) / 2);
    expect(angleOf('small')).toBeCloseTo(-Math.PI / 2 + Math.PI * 2 * 0.8);
    expect(angleOf('big-1')).toBeLessThan(angleOf('big-2'));
    expect(angleOf('big-3')).toBeLessThan(angleOf('small'));
  });

  it('leaves the order of the siblings as given', () => {
    const { placements } = radialRings('root', [
      { id: 'z', parentId: 'root', ring: 1 },
      { id: 'a', parentId: 'root', ring: 1 },
    ], 100, 50);

    expect(placements.get('z')?.angle).toBeLessThan(placements.get('a')?.angle ?? 0);
  });

  it('seats several centres on an inner ring, the first ring past it', () => {
    const { placements, radii } = radialRings('root', [
      { id: 'a', parentId: 'root', ring: 0 },
      { id: 'b', parentId: 'root', ring: 0 },
      { id: 'x', parentId: 'a', ring: 1 },
    ], 100, 50, 300, new Map([['a', BOX], ['b', BOX]]));

    expect(radii[0]).toBeGreaterThan(0);
    expect(distanceFromOrigin(placements.get('a'))).toBeCloseTo(radii[0]);
    expect(radii[1]).toBeGreaterThan(radii[0]);
  });
});

describe('layOutAroundCentres', () => {
  const nodeIds = ['c', 'a', 'b', 'd', 'e', 'lonely'];
  const links = [link('c', 'a'), link('b', 'a'), link('d', 'b')];

  it('reads the links both ways: a node reached against the arrow still sits on its ring', () => {
    const { placements } = layOutAroundCentres(nodeIds, links, ['c'], SPACING);

    expect(placements.get('c')).toMatchObject({ ...ORIGIN, ring: 0 });
    expect(placements.get('a')?.ring).toBe(1);
    expect(placements.get('b')?.ring).toBe(2);
    expect(placements.get('d')?.ring).toBe(3);
  });

  it('places nodes on their rings by distance from the nearest centre', () => {
    const { placements, radii } = layOutAroundCentres(nodeIds, links, ['c', 'd'], SPACING);

    expect(placements.get('c')?.ring).toBe(0);
    expect(placements.get('d')?.ring).toBe(0);
    expect(placements.get('a')?.ring).toBe(1);
    expect(placements.get('b')?.ring).toBe(1);
    expect(distanceFromOrigin(placements.get('a'))).toBeCloseTo(radii[1]);
  });

  it('puts several centres on an inner ring around the origin, which no node stands on', () => {
    const { placements, radii } = layOutAroundCentres(nodeIds, links, ['c', 'd'], { ...SPACING, boxes: new Map([['c', BOX], ['d', BOX]]) });

    expect(radii[0]).toBeGreaterThan(0);
    expect(distanceFromOrigin(placements.get('c'))).toBeCloseTo(radii[0]);
    expect([...placements.values()].every((placement) => distanceFromOrigin(placement) > 0)).toBe(true);
  });

  it('counts a link per ring, which is the ring itself', () => {
    const { ringHops } = layOutAroundCentres(nodeIds, links, ['c'], SPACING);

    expect(ringHops).toEqual([null, 1, 2, 3]);
  });

  it('counts no link for a stop on the way, and labels no ring that holds stops alone', () => {
    const stopped = layOutAroundCentres(['r', 'g', 'a', 'x'], [link('r', 'g'), link('g', 'a'), link('a', 'x')], ['r'], SPACING, (id) => id === 'g');

    expect(stopped.placements.get('a')?.ring).toBe(2);
    expect(stopped.ringHops).toEqual([null, null, 1, 2]);
  });

  it('puts the nodes no link reaches on a ring outside the others', () => {
    const { placements, radii, unreachableIds, unreachableRadius } = layOutAroundCentres(nodeIds, links, ['c'], SPACING);

    expect(unreachableIds).toEqual(['e', 'lonely']);
    expect(unreachableRadius).toBeGreaterThan(radii.at(-1) ?? 0);
    for (const id of unreachableIds) {
      expect(distanceFromOrigin(placements.get(id))).toBeCloseTo(unreachableRadius);
    }
  });

  it('ignores the centres that are not among the nodes, and the links to nodes that are not', () => {
    const layout = layOutAroundCentres(['a', 'b'], [link('a', 'ghost'), link('a', 'b')], ['ghost', 'a'], SPACING);

    expect(layout.centreIds).toEqual(['a']);
    expect(layout.placements.get('b')?.ring).toBe(1);
    expect(layOutAroundCentres(['a'], [], ['ghost'], SPACING).placements.size).toBe(0);
  });
});

describe('radialSpacing', () => {
  const NODE = 22;
  const spacing = radialSpacing(NODE);

  it('gives a node 2.5 diameters of arc and rings about 4.5 radii apart', () => {
    expect(spacing).toMatchObject({ ringGap: 99, minArc: 110 });
    expect(spacing.maxRingGap).toBe(spacing.ringGap * 2);
  });

  it('scales with the node', () => {
    expect(radialSpacing(44).minArc).toBe(spacing.minArc * 2);
  });

  it('keeps the nodes of a ring from overlapping, for one centre and thirty nodes', () => {
    const ids = Array.from({ length: 30 }, (_, index) => `n${index}`);
    const { placements } = layOutAroundCentres(['c', ...ids], ids.map((id) => link('c', id)), ['c'], spacing);
    const ring = ids.map((id) => placements.get(id)).filter((placement) => placement !== undefined);
    const chords = ring.map((placement, index) => {
      const next = ring[(index + 1) % ring.length];
      return Math.hypot(placement.x - next.x, placement.y - next.y);
    });

    expect(Math.min(...chords)).toBeGreaterThanOrEqual(NODE * 2 * 1.5);
  });

  it('fits six centres and sixty nodes within a few thousand units', () => {
    const centres = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'];
    const others = Array.from({ length: 60 }, (_, index) => `o${index}`);
    const links = others.map((id, index) => link(index < 20 ? centres[index % centres.length] : others[index - 20], id));
    const boxes = new Map(centres.map((id) => [id, { halfWidth: 75, above: 26, below: 70 }]));
    const { placements } = layOutAroundCentres([...centres, ...others], links, centres, { ...spacing, boxes });
    const points = [...placements.values()];
    const extent = (axis: 'x' | 'y'): number => Math.max(...points.map((point) => point[axis])) - Math.min(...points.map((point) => point[axis]));

    expect(placements.size).toBe(66);
    expect(extent('x')).toBeLessThan(3000);
    expect(extent('y')).toBeLessThan(3000);
  });
});
