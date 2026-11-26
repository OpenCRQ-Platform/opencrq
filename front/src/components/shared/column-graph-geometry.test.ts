import { describe, expect, it } from 'vitest';
import {
  bowedCurve,
  boxContains,
  boxesClearOf,
  boxesClearOfEachOther,
  curveMidpoint,
  distanceToCurve,
  edgeCurve,
  endTangent,
  roomAround,
  roomBeside,
  startTangent,
  straightCurve,
  trimCurve,
} from './column-graph-geometry';

const TOLERANCE = 20;

describe('straightCurve', () => {
  it('runs straight between the two outlines, whichever way the nodes stand', () => {
    const curve = straightCurve({ x: 0, y: 0, reach: 10 }, { x: 0, y: -100, reach: 20 });

    expect(curve?.start).toEqual({ x: 0, y: -10 });
    expect(curve?.end).toEqual({ x: 0, y: -80 });
    expect(curve === null ? null : endTangent(curve)).toEqual({ x: 0, y: -1 });
    expect(curve === null ? null : curveMidpoint(curve)).toEqual({ x: 0, y: -45 });
  });

  it('draws nothing between two nodes whose outlines touch', () => {
    expect(straightCurve({ x: 0, y: 0, reach: 10 }, { x: 15, y: 0, reach: 10 })).toBeNull();
  });
});

describe('bowedCurve', () => {
  const from = { x: 0, y: 0, reach: 10 };
  const to = { x: 200, y: 0, reach: 10 };

  it('bows the same pair to opposite sides when read the other way', () => {
    const forward = bowedCurve(from, to);
    const backward = bowedCurve(to, from);

    expect(forward === null ? 0 : curveMidpoint(forward).y).toBeLessThan(0);
    expect(backward === null ? 0 : curveMidpoint(backward).y).toBeGreaterThan(0);
    expect(Math.abs(forward === null ? 0 : curveMidpoint(forward).y)).toBeCloseTo(Math.abs(backward === null ? 0 : curveMidpoint(backward).y));
  });

  it('ends on each outline with a head pointing at the node centre', () => {
    const curve = bowedCurve(from, to);
    if (curve === null) {
      throw new Error('expected a curve');
    }
    const head = endTangent(curve);
    const towardsCentre = { x: (to.x - curve.end.x) / 10, y: (to.y - curve.end.y) / 10 };

    expect(Math.hypot(curve.end.x - to.x, curve.end.y - to.y)).toBeCloseTo(10);
    expect(head.x).toBeCloseTo(towardsCentre.x);
    expect(head.y).toBeCloseTo(towardsCentre.y);
  });

  it('draws nothing between two nodes whose outlines touch', () => {
    expect(bowedCurve(from, { x: 15, y: 0, reach: 10 })).toBeNull();
  });
});

describe('edgeCurve', () => {
  it('leaves and enters the two nodes horizontally, cut at each one\'s reach', () => {
    const curve = edgeCurve({ x: 0, y: 0, reach: 10 }, { x: 200, y: 80, reach: 12 }, TOLERANCE);

    expect(curve?.start).toEqual({ x: 10, y: 0 });
    expect(curve?.end).toEqual({ x: 188, y: 80 });
    expect(curve?.c1.y).toBe(0);
    expect(curve?.c2.y).toBe(80);
  });

  it('points the head along the curve\'s end, which is horizontal', () => {
    const curve = edgeCurve({ x: 0, y: 0, reach: 10 }, { x: 200, y: 80, reach: 12 }, TOLERANCE);

    expect(curve === null ? null : endTangent(curve)).toEqual({ x: 1, y: 0 });
    expect(curve === null ? null : startTangent(curve)).toEqual({ x: -1, y: 0 });
  });

  it('arcs out to the right between two nodes of one column', () => {
    const curve = edgeCurve({ x: 0, y: 0, reach: 10 }, { x: 5, y: 110, reach: 10 }, TOLERANCE);

    expect(curve).not.toBeNull();
    expect(curve!.c1.x).toBeGreaterThan(curve!.start.x);
    expect(curve!.c2.x).toBeGreaterThan(curve!.end.x);
    expect(curveMidpoint(curve!).x).toBeGreaterThan(5);
  });

  it('swings the arc between two neighbours of one column past the label under the upper one', () => {
    const curve = edgeCurve({ x: 0, y: 0, reach: 10 }, { x: 0, y: 110, reach: 10 }, TOLERANCE);

    expect(curveMidpoint(curve!).x).toBeGreaterThan(65);
  });

  it('points both ends of an arc within one column at the centre of their node', () => {
    const from = { x: 0, y: 0, reach: 10 };
    const to = { x: 0, y: 120, reach: 12 };
    const curve = edgeCurve(from, to, TOLERANCE)!;

    const intoStart = startTangent(curve);
    const intoEnd = endTangent(curve);
    const towards = (point: { x: number, y: number }, centre: { x: number, y: number }) => {
      const length = Math.hypot(centre.x - point.x, centre.y - point.y);
      return { x: (centre.x - point.x) / length, y: (centre.y - point.y) / length };
    };
    expect(intoStart.x).toBeCloseTo(towards(curve.start, from).x);
    expect(intoStart.y).toBeCloseTo(towards(curve.start, from).y);
    expect(intoEnd.x).toBeCloseTo(towards(curve.end, to).x);
    expect(intoEnd.y).toBeCloseTo(towards(curve.end, to).y);
  });

  it('draws nothing between two nodes too close for a line to show', () => {
    expect(edgeCurve({ x: 0, y: 0, reach: 10 }, { x: 15, y: 0, reach: 10 }, 5)).toBeNull();
    expect(edgeCurve({ x: 0, y: 0, reach: 10 }, { x: 0, y: 15, reach: 10 }, TOLERANCE)).toBeNull();
  });
});

describe('curveMidpoint', () => {
  it('sits halfway between the two nodes, where the pill goes', () => {
    const curve = edgeCurve({ x: 0, y: 0, reach: 10 }, { x: 200, y: 80, reach: 10 }, TOLERANCE);

    expect(curve === null ? null : curveMidpoint(curve)).toEqual({ x: 100, y: 40 });
  });
});

describe('trimCurve', () => {
  it('pulls the end back along its tangent and keeps the tangent', () => {
    const curve = edgeCurve({ x: 0, y: 0, reach: 10 }, { x: 200, y: 80, reach: 10 }, TOLERANCE)!;
    const trimmed = trimCurve(curve, 0, 6);

    expect(trimmed.end).toEqual({ x: 184, y: 80 });
    expect(trimmed.start).toEqual(curve.start);
    expect(endTangent(trimmed)).toEqual(endTangent(curve));
  });
});

describe('distanceToCurve', () => {
  const curve = edgeCurve({ x: 0, y: 0, reach: 10 }, { x: 200, y: 80, reach: 10 }, TOLERANCE)!;

  it('is nothing on the curve and grows away from it', () => {
    expect(distanceToCurve(curve, curveMidpoint(curve))).toBeLessThan(0.5);
    expect(distanceToCurve(curve, { x: 40, y: 60 })).toBeGreaterThan(30);
  });
});

describe('boxContains', () => {
  it('holds the points inside the box, edges included', () => {
    const box = { x: 10, y: 10, halfWidth: 5, halfHeight: 2 };

    expect(boxContains(box, { x: 15, y: 12 })).toBe(true);
    expect(boxContains(box, { x: 16, y: 10 })).toBe(false);
  });
});

describe('boxesClearOfEachOther', () => {
  const at = (id: string, x: number, y: number) => ({ id, box: { x, y, halfWidth: 10, halfHeight: 5 } });

  it('drops a box that overlaps one kept before it, and keeps the first', () => {
    const kept = boxesClearOfEachOther([at('a', 0, 0), at('b', 5, 3), at('c', 100, 0)]);

    expect(kept.map((item) => item.id)).toEqual(['a', 'c']);
  });

  it('keeps boxes side by side or one above the other', () => {
    const kept = boxesClearOfEachOther([at('a', 0, 0), at('b', 25, 0), at('c', 0, 12)]);

    expect(kept.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('boxesClearOf', () => {
  const at = (id: string, x: number, y: number) => ({ id, box: { x, y, halfWidth: 10, halfHeight: 5 } });
  const obstacle = { x: 100, y: 0, halfWidth: 20, halfHeight: 20 };

  it('drops a box that overlaps an obstacle as well as one that overlaps a box kept before it', () => {
    const kept = boxesClearOf([at('a', 0, 0), at('b', 5, 3), at('c', 100, 10), at('d', 200, 0)], [obstacle], () => false);

    expect(kept.map((item) => item.id)).toEqual(['a', 'd']);
  });

  it('keeps a box always kept whatever it overlaps, and has the ones after it clear it', () => {
    const kept = boxesClearOf([at('a', 0, 0), at('b', 100, 10), at('c', 105, 12)], [obstacle], (item) => item.id === 'b');

    expect(kept.map((item) => item.id)).toEqual(['a', 'b']);
  });
});

describe('roomBeside', () => {
  const legend = { left: 0, top: 100, right: 80, bottom: 200 };

  it('runs to the canvas edge with nothing over the canvas', () => {
    expect(roomBeside(300, 150, 6, 'left', 0, [])).toBe(300);
    expect(roomBeside(300, 150, 6, 'right', 1000, [])).toBe(700);
  });

  it('stops at a panel that covers the height of the name and lies on that side', () => {
    expect(roomBeside(300, 150, 6, 'left', 0, [legend])).toBe(220);
    expect(roomBeside(300, 99, 6, 'left', 0, [legend])).toBe(220);
  });

  it('ignores a panel above or below the name, or on the other side', () => {
    expect(roomBeside(300, 50, 6, 'left', 0, [legend])).toBe(300);
    expect(roomBeside(300, 150, 6, 'right', 1000, [legend])).toBe(700);
  });
});

describe('roomAround', () => {
  const legend = { left: 0, top: 100, right: 80, bottom: 200 };

  it('is twice the room on the nearer side', () => {
    expect(roomAround(300, 50, 6, 0, 1000, [])).toBe(600);
    expect(roomAround(300, 150, 6, 0, 1000, [legend])).toBe(440);
  });
});
