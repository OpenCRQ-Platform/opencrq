import { describe, expect, it } from 'vitest';
import type { Frame } from './column-graph-framing';
import { anyPointOutOfSight, clearAreaOf, fitBoxOf, frameBoxes, keptViewApplies, largestMove, nodeSetDigest } from './column-graph-framing';

const SIZE = { width: 800, height: 400 };
const OPTIONS = { padding: 10, minZoom: 0.1, maxZoom: 2, boxScale: (zoom: number) => zoom };

/** Where a graph point lands on the canvas at `frame`. */
const onScreen = (frame: Frame, x: number, y: number): { x: number, y: number } => ({
  x: (x - frame.x) * frame.zoom + SIZE.width / 2,
  y: (y - frame.y) * frame.zoom + SIZE.height / 2,
});

describe('frameBoxes', () => {
  it('fits the boxes whole, captions included, rather than their centres', () => {
    const boxes = [{ x: -300, y: 0, halfWidth: 50, halfHeight: 20 }, { x: 300, y: 0, halfWidth: 50, halfHeight: 20 }];

    const frame = frameBoxes(boxes, SIZE, [], OPTIONS);

    expect(frame?.zoom).toBeCloseTo(780 / 700, 3);
    expect(frame === null ? null : onScreen(frame, -350, 0).x).toBeCloseTo(10, 3);
  });

  it('stops at the largest zoom that fits, where a label stops shrinking', () => {
    const boxes = [{ x: -1000, y: 0, halfWidth: 100, halfHeight: 10 }, { x: 1000, y: 0, halfWidth: 100, halfHeight: 10 }];
    const textFloor = { ...OPTIONS, boxScale: (zoom: number) => Math.max(zoom, 0.8) };

    const frame = frameBoxes(boxes, SIZE, [], textFloor);

    expect(frame).not.toBeNull();
    const zoom = frame?.zoom ?? 0;
    expect(2000 * zoom + 200 * Math.max(zoom, 0.8)).toBeLessThanOrEqual(780.01);
    expect(2000 * (zoom + 0.001) + 200 * Math.max(zoom + 0.001, 0.8)).toBeGreaterThan(780);
  });

  it('keeps the drawing clear of a rail on the left and of a panel on the right', () => {
    const boxes = [{ x: 0, y: 0, halfWidth: 100, halfHeight: 100 }];
    const rail = { left: 12, top: 100, right: 52, bottom: 300 };
    const sideList = { left: 500, top: 0, right: 800, bottom: 400 };

    const frame = frameBoxes(boxes, SIZE, [rail, sideList], OPTIONS);

    expect(frame).not.toBeNull();
    if (frame !== null) {
      expect(onScreen(frame, -100, 0).x).toBeGreaterThanOrEqual(52);
      expect(onScreen(frame, 100, 0).x).toBeLessThanOrEqual(500);
    }
  });

  it('passes a wide drawing above a low toolbar rather than beside it', () => {
    const boxes = [{ x: 0, y: 0, halfWidth: 380, halfHeight: 20 }];
    const toolbar = { left: 12, top: 360, right: 300, bottom: 392 };

    const frame = frameBoxes(boxes, SIZE, [toolbar], OPTIONS);

    expect(frame).not.toBeNull();
    if (frame !== null) {
      expect(onScreen(frame, 0, 20).y).toBeLessThanOrEqual(360);
      expect(frame.zoom).toBeGreaterThan(1);
    }
  });

  it('frames nothing without a box', () => {
    expect(frameBoxes([], SIZE, [], OPTIONS)).toBeNull();
  });
});

describe('anyPointOutOfSight', () => {
  const margin = 20;

  it('sees nothing out of sight when every point is on the canvas and under no panel', () => {
    expect(anyPointOutOfSight([{ x: 100, y: 100 }, { x: 700, y: 300 }], SIZE, [], margin)).toBe(false);
  });

  it.each([
    ['left of the canvas', { x: -5, y: 100 }],
    ['right of the canvas', { x: 805, y: 100 }],
    ['above the canvas', { x: 100, y: -5 }],
    ['below the canvas', { x: 100, y: 405 }],
    ['inside the margin, where a name would be cut', { x: 10, y: 100 }],
  ])('sees a point %s', (_where, point) => {
    expect(anyPointOutOfSight([{ x: 400, y: 200 }, point], SIZE, [], margin)).toBe(true);
  });

  it('sees a point under a panel, on its edge included', () => {
    const rail = { left: 700, top: 50, right: 780, bottom: 250 };

    expect(anyPointOutOfSight([{ x: 740, y: 100 }], SIZE, [rail], margin)).toBe(true);
    expect(anyPointOutOfSight([{ x: 700, y: 50 }], SIZE, [rail], margin)).toBe(true);
    expect(anyPointOutOfSight([{ x: 699, y: 100 }], SIZE, [rail], margin)).toBe(false);
  });

  it('sees nothing out of sight with no point', () => {
    expect(anyPointOutOfSight([], SIZE, [], margin)).toBe(false);
  });
});

describe('nodeSetDigest and keptViewApplies', () => {
  it('is the same for the same nodes in any order', () => {
    expect(nodeSetDigest(['a', 'b', 'c'])).toBe(nodeSetDigest(['c', 'a', 'b']));
  });

  it.each([
    ['a node more', ['a', 'b', 'c', 'd']],
    ['a node fewer', ['a', 'b']],
    ['another node', ['a', 'b', 'x']],
  ])('differs with %s', (_change, ids) => {
    expect(nodeSetDigest(ids)).not.toBe(nodeSetDigest(['a', 'b', 'c']));
  });

  it('applies a kept view only to the drawing it was kept for', () => {
    const digest = nodeSetDigest(['a', 'b']);

    expect(keptViewApplies(digest, digest)).toBe(true);
    expect(keptViewApplies(nodeSetDigest(['a', 'b', 'requirement']), digest)).toBe(false);
  });

  it('never applies a view kept without a digest', () => {
    expect(keptViewApplies(undefined, nodeSetDigest(['a']))).toBe(false);
  });
});

describe('fitBoxOf', () => {
  it('takes the box its caller measured as it is', () => {
    expect(fitBoxOf({ x: 10, y: 20 }, 22, { halfWidth: 60, halfHeight: 30 }, 150, 40)).toEqual({ x: 10, y: 20, halfWidth: 60, halfHeight: 30 });
  });

  it('keeps the widest name under a node with no box, down to the caption allowance', () => {
    expect(fitBoxOf({ x: 10, y: 20 }, 22, undefined, 150, 40)).toEqual({ x: 10, y: 40, halfWidth: 75, halfHeight: 42 });
  });

  it('never narrows a node below its own ink', () => {
    expect(fitBoxOf({ x: 0, y: 0 }, 90, undefined, 150, 40).halfWidth).toBe(90);
  });
});

describe('largestMove', () => {
  it('is the furthest any point travelled', () => {
    expect(largestMove([{ x: 0, y: 0 }, { x: 10, y: 10 }], [{ x: 3, y: 4 }, { x: 10, y: 11 }])).toBe(5);
  });

  it('is zero for points that did not move, or none', () => {
    expect(largestMove([{ x: 1, y: 1 }], [{ x: 1, y: 1 }])).toBe(0);
    expect(largestMove([], [])).toBe(0);
  });
});

describe('clearAreaOf', () => {
  it('is the whole canvas with nothing over it', () => {
    expect(clearAreaOf(SIZE, [])).toEqual({ left: 0, top: 0, right: 800, bottom: 400 });
  });

  it('keeps the side of a tall panel that leaves the most room', () => {
    const panel = { left: 560, top: 0, right: 800, bottom: 400 };
    const area = clearAreaOf(SIZE, [panel]);
    expect(area.left).toBe(0);
    expect(area.right).toBeLessThanOrEqual(552);
  });

  it('clears a low panel from above', () => {
    const area = clearAreaOf(SIZE, [{ left: 0, top: 300, right: 800, bottom: 400 }]);
    expect(area.bottom).toBeLessThanOrEqual(292);
    expect(area.left).toBe(0);
    expect(area.right).toBe(800);
  });
});
