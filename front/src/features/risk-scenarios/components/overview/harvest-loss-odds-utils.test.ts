import { describe, expect, it } from 'vitest';
import { curveEndYear, labelReadsLeft, markerYear, neverShare, worldOdds, yearTimestamp } from './harvest-loss-odds-utils';

const CURVE = [
  { years: 0, middle: 0, pessimistic: 0, optimistic: 0 },
  { years: 5, middle: 0.1, pessimistic: 0.05, optimistic: 0.15 },
  { years: 30, middle: 0.87, pessimistic: 0.81, optimistic: 0.93 },
];

describe('curveEndYear', () => {
  it('should end the curve on the survey year plus its last timeframe', () => {
    expect(curveEndYear(2025, CURVE)).toBe(2055);
  });
});

describe('markerYear', () => {
  it('should mark the end of sensitivity', () => {
    expect(markerYear(2025, CURVE, 2034)).toBe(2034);
  });

  it('should mark data sensitive forever, or past the survey, at the end of the curve', () => {
    expect(markerYear(2025, CURVE, null)).toBe(2055);
    expect(markerYear(2025, CURVE, 2070)).toBe(2055);
  });
});

describe('neverShare', () => {
  it('should leave the share the last timeframe does not reach', () => {
    expect(neverShare(CURVE)).toBeCloseTo(0.13, 10);
  });
});

describe('labelReadsLeft', () => {
  it('should turn a label leftward in the last quarter of the axis only', () => {
    expect(labelReadsLeft(2034, 2025, 2055)).toBe(false);
    expect(labelReadsLeft(2055, 2025, 2055)).toBe(true);
  });
});

describe('worldOdds', () => {
  it('should say a share below a half as 1 world in N', () => {
    expect(worldOdds(0.326)).toEqual({ kind: 'one-in', worlds: 3 });
    expect(worldOdds(0.08)).toEqual({ kind: 'one-in', worlds: 13 });
  });

  it('should say a larger share in tenths, and an empty or full one plainly', () => {
    expect(worldOdds(0.87)).toEqual({ kind: 'in-ten', worlds: 9 });
    expect(worldOdds(0.97)).toEqual({ kind: 'nearly-all' });
    expect(worldOdds(0)).toEqual({ kind: 'none' });
  });
});

describe('yearTimestamp', () => {
  it('should place a year on its first day in UTC', () => {
    expect(new Date(yearTimestamp(2034)).toISOString()).toBe('2034-01-01T00:00:00.000Z');
  });
});
