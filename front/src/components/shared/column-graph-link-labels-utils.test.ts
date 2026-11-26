import { describe, expect, it } from 'vitest';
import type { Curve } from './column-graph-geometry';
import {
  labelSpots,
  linkLabelSize,
  linkLabelsReadable,
  placeLinkLabels,
  spotAlong,
  strokedSegments,
  turnedBoxesOverlap,
  uprightAngle,
} from './column-graph-link-labels-utils';

const line = (x1: number, y1: number, x2: number, y2: number): Curve => ({
  start: { x: x1, y: y1 },
  c1: { x: x1, y: y1 },
  c2: { x: x2, y: y2 },
  end: { x: x2, y: y2 },
});

const measure = (text: string): number => text.length * 5;

describe('uprightAngle', () => {
  it('leaves an angle that already reads left to right', () => {
    expect(uprightAngle(0.4)).toBeCloseTo(0.4);
    expect(uprightAngle(Math.PI / 2)).toBeCloseTo(Math.PI / 2);
  });

  it('turns an upside-down angle half a turn', () => {
    expect(uprightAngle(Math.PI)).toBeCloseTo(0);
    expect(uprightAngle(-3 * Math.PI / 4)).toBeCloseTo(Math.PI / 4);
    expect(uprightAngle(-Math.PI / 2)).toBeCloseTo(Math.PI / 2);
  });
});

describe('spotAlong', () => {
  it('finds the point at a fraction of the length of a straight line', () => {
    const spot = spotAlong([line(0, 0, 100, 0)], 0.25);

    expect(spot?.x).toBeCloseTo(25);
    expect(spot?.y).toBeCloseTo(0);
    expect(spot?.angle).toBeCloseTo(0);
  });

  it('keeps the text upright on a line running right to left', () => {
    expect(spotAlong([line(100, 0, 0, 0)], 0.5)?.angle).toBeCloseTo(0);
  });

  it('measures the fraction over every segment of a route, not each one', () => {
    const spot = spotAlong([line(0, 0, 100, 0), line(100, 0, 100, 300)], 0.5);

    expect(spot?.x).toBeCloseTo(100);
    expect(spot?.y).toBeCloseTo(100);
    expect(Math.abs(spot?.angle ?? 0)).toBeCloseTo(Math.PI / 2);
  });

  it('has no spot on a line of no length', () => {
    expect(spotAlong([line(5, 5, 5, 5)], 0.5)).toBeNull();
  });
});

describe('labelSpots', () => {
  it('tries the middle, then a third, then two thirds', () => {
    const spots = labelSpots([line(0, 0, 300, 0)]);

    expect(spots.map((spot) => Math.round(spot.x))).toEqual([150, 100, 200]);
  });
});

describe('strokedSegments', () => {
  it('pulls the head ends back, so the middle of the line is the middle of what is drawn', () => {
    const [segment] = strokedSegments([line(0, 0, 100, 0)], 10, 0);

    expect(segment.start.x).toBeCloseTo(10);
    expect(segment.end.x).toBeCloseTo(100);
  });

  it('trims the first and the last segment of a route only', () => {
    const route = strokedSegments([line(0, 0, 50, 0), line(50, 0, 50, 50), line(50, 50, 100, 50)], 8, 8);

    expect(route[0].start.x).toBeCloseTo(8);
    expect(route[1].start).toEqual({ x: 50, y: 0 });
    expect(route[2].end.x).toBeCloseTo(92);
  });
});

describe('turnedBoxesOverlap', () => {
  const box = (x: number, y: number, angle: number) => ({ x, y, angle, halfLength: 20, halfThickness: 5 });

  it('tells two boxes side by side along parallel diagonals from two overlapping ones', () => {
    const angle = Math.PI / 4;

    expect(turnedBoxesOverlap(box(0, 0, angle), box(10, -10, angle))).toBe(false);
    expect(turnedBoxesOverlap(box(0, 0, angle), box(5, -5, angle))).toBe(true);
  });

  it('overlaps boxes sharing a centre whatever their angles', () => {
    expect(turnedBoxesOverlap(box(0, 0, 0), box(1, 1, Math.PI / 2))).toBe(true);
  });
});

describe('linkLabelSize and linkLabelsReadable', () => {
  it('keeps the size on screen between 9 and 15 pixels', () => {
    expect(linkLabelSize(1)).toBeCloseTo(9);
    expect(linkLabelSize(0.4) * 0.4).toBeCloseTo(9);
    expect(linkLabelSize(0.2) * 0.2).toBeCloseTo(9);
    expect(linkLabelSize(2) * 2).toBeCloseTo(15);
    expect(linkLabelSize(10) * 10).toBeCloseTo(15);
  });

  it('shows the label down to a very low zoom, less low on a crowded graph', () => {
    expect(linkLabelsReadable(0.4, 62)).toBe(true);
    expect(linkLabelsReadable(0.15, 10)).toBe(true);
    expect(linkLabelsReadable(0.1, 10)).toBe(false);
    expect(linkLabelsReadable(0.4, 600)).toBe(true);
    expect(linkLabelsReadable(0.2, 600)).toBe(false);
  });
});

describe('placeLinkLabels', () => {
  const request = (linkId: string, priority: number, y = 0) => ({
    linkId,
    text: 'depends on',
    priority,
    spots: labelSpots([line(0, y, 600, y)]),
  });

  it('puts a label at the middle of its link when nothing is there', () => {
    const [placed] = placeLinkLabels([request('a', 0)], measure, 9, []);

    expect(placed.spot.x).toBeCloseTo(300);
  });

  it('moves to the next spot when a node covers the middle', () => {
    const node = { x: 300, y: 0, halfWidth: 15, halfHeight: 30 };
    const [placed] = placeLinkLabels([request('a', 0)], measure, 9, [node]);

    expect(placed.spot.x).toBeCloseTo(200);
  });

  it('drops a label with no clear spot', () => {
    const nodes = [300, 200, 400].map((x) => ({ x, y: 0, halfWidth: 15, halfHeight: 30 }));

    expect(placeLinkLabels([request('a', 0)], measure, 9, nodes)).toEqual([]);
  });

  it('keeps a label with some priority at its first spot when none is clear', () => {
    const nodes = [300, 200, 400].map((x) => ({ x, y: 0, halfWidth: 15, halfHeight: 30 }));
    const [placed] = placeLinkLabels([request('a', 1)], measure, 9, nodes);

    expect(placed.spot.x).toBeCloseTo(300);
  });

  it('serves the higher priority first, so the other one gives way', () => {
    const placed = placeLinkLabels([request('low', 0), request('high', 2)], measure, 9, []);

    expect(placed.map(({ linkId, spot }) => [linkId, Math.round(spot.x)])).toEqual([['high', 300], ['low', 200]]);
  });

  it('keeps two labels of parallel links apart without dropping either', () => {
    const placed = placeLinkLabels([request('a', 0, 0), request('b', 0, 30)], measure, 9, []);

    expect(placed).toHaveLength(2);
  });

  it('moves the second of two labels that would share a place', () => {
    const placed = placeLinkLabels([request('a', 0, 0), request('b', 0, 2)], measure, 9, []);

    expect(placed.map(({ spot }) => Math.round(spot.x))).toEqual([300, 200]);
  });
});
