import { describe, expect, it } from 'vitest';
import { formatTimeTick, nearestIndex, niceTicks, rightGutter, timeTicks } from './time-series-chart-utils';

const DAY_MS = 86_400_000;

describe('niceTicks', () => {
  it('should cover the maximum with round steps from the minimum', () => {
    expect(niceTicks(0, 87, 5)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceTicks(0, 1_200_000, 5)).toEqual([0, 250_000, 500_000, 750_000, 1_000_000, 1_250_000]);
  });

  it('should give a flat series an axis of one step', () => {
    expect(niceTicks(0, 0, 5)).toEqual([0, 1]);
  });
});

describe('timeTicks', () => {
  it('should mark a short window by days', () => {
    const start = Date.UTC(2026, 10, 1);
    const ticks = timeTicks(start, start + 9 * DAY_MS, 10);
    expect(ticks).toHaveLength(10);
    expect(ticks[1] - ticks[0]).toBe(DAY_MS);
  });

  it('should widen the day step until the ticks fit', () => {
    const start = Date.UTC(2026, 10, 1);
    const ticks = timeTicks(start, start + 29 * DAY_MS, 6);
    expect(ticks.length).toBeLessThanOrEqual(6);
    expect(ticks[1] - ticks[0]).toBe(7 * DAY_MS);
  });

  it('should mark a long window by month starts', () => {
    const ticks = timeTicks(Date.UTC(2026, 0, 15), Date.UTC(2026, 11, 20), 12);
    expect(ticks[0]).toBe(Date.UTC(2026, 1, 1));
    expect(ticks.at(-1)).toBe(Date.UTC(2026, 11, 1));
    expect(ticks).toHaveLength(11);
  });

  it('should skip months when they do not fit', () => {
    const ticks = timeTicks(Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 31), 4);
    expect(ticks).toEqual([Date.UTC(2026, 0, 1), Date.UTC(2026, 3, 1), Date.UTC(2026, 6, 1), Date.UTC(2026, 9, 1)]);
  });

  it('should mark a window of decades by round years when a yearly month step does not fit', () => {
    const ticks = timeTicks(Date.UTC(2025, 0, 1), Date.UTC(2055, 0, 1), 8);
    expect(ticks).toEqual([2025, 2030, 2035, 2040, 2045, 2050, 2055].map((year) => Date.UTC(year, 0, 1)));
  });

  it('should give no tick to an empty window', () => {
    expect(timeTicks(10, 10, 5)).toEqual([]);
  });
});

describe('formatTimeTick', () => {
  it('should name the months in the application language, read in UTC', () => {
    expect(formatTimeTick(Date.UTC(2026, 8, 1), 'fr', { month: 'short' })).toBe('sept.');
    expect(formatTimeTick(Date.UTC(2026, 8, 1), 'en', { month: 'short' })).toBe('Sep');
  });
});

describe('nearestIndex', () => {
  it('should find the closest value', () => {
    expect(nearestIndex([0, 10, 20], 14)).toBe(1);
    expect(nearestIndex([0, 10, 20], 16)).toBe(2);
    expect(nearestIndex([], 3)).toBe(-1);
  });
});

describe('rightGutter', () => {
  it('should keep the default margin when no rule carries a label', () => {
    expect(rightGutter([], 12, 7, 6)).toBe(12);
    expect(rightGutter([undefined], 12, 7, 6)).toBe(12);
  });

  it('should widen with the longest label so a longer locale or capacity still fits', () => {
    expect(rightGutter(['Capacity 3'], 12, 7, 6)).toBe(82);
    expect(rightGutter(['Capacity 3', 'Capacité 12'], 12, 7, 6)).toBe(89);
  });
});
