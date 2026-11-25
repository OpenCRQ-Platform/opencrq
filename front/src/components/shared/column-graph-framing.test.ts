import { describe, expect, it } from 'vitest';
import type { Frame } from './column-graph-framing';
import { frameBoxes } from './column-graph-framing';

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
