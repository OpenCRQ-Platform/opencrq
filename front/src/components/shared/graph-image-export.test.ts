import { describe, expect, it } from 'vitest';
import { drawingBounds, graphImageFileName, imageScale, isoDay } from './graph-image-export';

describe('drawingBounds', () => {
  it('covers every box, past a margin of its own', () => {
    const bounds = drawingBounds([
      { x: 0, y: 0, halfWidth: 10, halfHeight: 20 },
      { x: 100, y: -50, halfWidth: 30, halfHeight: 5 },
    ]);

    expect(bounds).not.toBeNull();
    expect(bounds?.minX).toBeLessThan(-10);
    expect(bounds?.maxX).toBeGreaterThan(130);
    expect(bounds?.minY).toBeLessThan(-55);
    expect(bounds?.maxY).toBeGreaterThan(20);
  });

  it('has nothing to bound while no node is placed', () => {
    expect(drawingBounds([])).toBeNull();
    expect(drawingBounds([{ x: Number.NaN, y: 0, halfWidth: 1, halfHeight: 1 }])).toBeNull();
  });
});

describe('imageScale', () => {
  it('paints a small graph at twice the resolution of the screen', () => {
    expect(imageScale({ minX: 0, minY: 0, maxX: 400, maxY: 300 }, 100, 200)).toBe(2);
  });

  it('shrinks a large graph so no side passes 8,000 pixels', () => {
    const bounds = { minX: -6000, minY: -1500, maxX: 6000, maxY: 1500 };
    const scale = imageScale(bounds, 100, 200);

    expect(scale).toBeLessThan(1);
    expect((bounds.maxX - bounds.minX) * scale).toBeLessThan(8000);
  });

  it('shrinks a tall graph by its height as well', () => {
    const bounds = { minX: 0, minY: 0, maxX: 500, maxY: 9000 };

    expect((bounds.maxY - bounds.minY) * imageScale(bounds, 200, 300) + 200).toBeLessThan(8000);
  });
});

describe('graphImageFileName', () => {
  it('names the file after the title and the day, with no character a file system refuses', () => {
    expect(graphImageFileName('Blast radius of Billing: core / EU', '2026-11-25')).toBe('Blast-radius-of-Billing-core-EU-2026-11-25.png');
  });

  it('falls back to a name of its own for a title made of nothing a file name keeps', () => {
    expect(graphImageFileName(' / ', '2026-11-25')).toBe('graph-2026-11-25.png');
  });
});

describe('isoDay', () => {
  it('dates the image by the local calendar day', () => {
    expect(isoDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});
