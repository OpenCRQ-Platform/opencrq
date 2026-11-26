import { describe, expect, it } from 'vitest';
import { freestAngle, layOutAroundCentres, namesRingRadius, radialRings, radialSpacing, sourceRingRadius } from './radial-layout-utils';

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

describe('radialRings', () => {
  it('opens the inner ring of five centres wide enough for their names', () => {
    const boxes = new Map(['a', 'b', 'c', 'd', 'e'].map((id) => [id, BOX]));
    const entries = [...boxes.keys()].map((id) => ({ id, parentId: 'root', ring: 0 }));

    const { placements } = radialRings('root', entries, 100, 50, 200, boxes);

    const radius = distanceFromOrigin(placements.get('a'));
    expect(radius * Math.PI * 2).toBeGreaterThanOrEqual(5 * 200);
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
  it('scales the rings and the arc with the node as the reference graphs do', () => {
    const small = radialSpacing(6.5, 0);
    const large = radialSpacing(22, 0);

    expect(small).toMatchObject({ ringGap: 80, minArc: 48 });
    expect(large.ringGap).toBeGreaterThan(small.ringGap * 3);
    expect(large.maxRingGap).toBe(large.ringGap * 2);
  });

  it('never lets the arc fall below the width of a name', () => {
    expect(radialSpacing(22, 150).minArc).toBeGreaterThanOrEqual(150);
    expect(radialSpacing(6.5, 150).minArc).toBeGreaterThanOrEqual(150);
  });

  it('keeps neighbours of a ring a name apart', () => {
    const spacing = radialSpacing(22, 150);
    const ids = Array.from({ length: 12 }, (_, index) => `n${index}`);
    const { placements } = layOutAroundCentres(['c', ...ids], ids.map((id) => link('c', id)), ['c'], spacing);
    const ring = ids.map((id) => placements.get(id)).filter((placement) => placement !== undefined);
    const chords = ring.map((placement, index) => {
      const next = ring[(index + 1) % ring.length];
      return Math.hypot(placement.x - next.x, placement.y - next.y);
    });

    expect(Math.min(...chords)).toBeGreaterThanOrEqual(spacing.minArc * 0.95);
  });

  it('spreads five centres and their neighbours over a wide area', () => {
    const spacing = radialSpacing(22, 150);
    const centres = ['c1', 'c2', 'c3', 'c4', 'c5'];
    const others = Array.from({ length: 27 }, (_, index) => `o${index}`);
    const links = others.map((id, index) => link(centres[index % centres.length], id));
    const boxes = new Map(centres.map((id) => [id, { halfWidth: 75, above: 26, below: 70 }]));
    const { placements } = layOutAroundCentres([...centres, ...others], links, centres, { ...spacing, boxes });
    const xs = [...placements.values()].map((placement) => placement.x);

    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(spacing.ringGap * 2);
  });
});
