import { describe, expect, it } from 'vitest';
import {
  DECRYPTION_HORIZON_RESPONDENTS,
  DECRYPTION_HORIZON_SOURCE,
  DECRYPTION_HORIZON_SURVEY_YEAR,
  decryptionArrivalCurve,
  decryptionArrivalProbability,
  decryptionArrivalReadings,
  decryptionArrivalYear,
  surveyAverages,
} from './decryption-horizon';

const averageAt = (years: number) => surveyAverages().find((average) => average.years === years)!;

describe('surveyAverages', () => {
  it('should reproduce the averages the report publishes', () => {
    expect(averageAt(5).optimistic).toBeCloseTo(0.15, 2);
    expect(averageAt(10).pessimistic).toBeCloseTo(0.28, 2);
    expect(averageAt(10).optimistic).toBeCloseTo(0.49, 2);
    expect(averageAt(15).pessimistic).toBeCloseTo(0.51, 2);
    expect(averageAt(15).optimistic).toBeCloseTo(0.70, 2);
    expect(averageAt(20).pessimistic).toBeCloseTo(0.69, 2);
  });
});

describe('decryptionArrivalProbability', () => {
  it('should read the middle of the two averages at each timeframe', () => {
    for (const { years, optimistic, pessimistic } of surveyAverages()) {
      expect(decryptionArrivalProbability(years)).toBe((optimistic + pessimistic) / 2);
    }
  });

  it('should start at 0 on the survey year and never decrease', () => {
    expect(decryptionArrivalProbability(0)).toBe(0);
    const probabilities = Array.from({ length: 41 }, (_, years) => decryptionArrivalProbability(years));
    probabilities.slice(1).forEach((probability, index) => expect(probability).toBeGreaterThanOrEqual(probabilities[index]));
  });

  it('should stay below 1 past the last timeframe, the experts who answer "if ever" included', () => {
    expect(decryptionArrivalProbability(100)).toBe(decryptionArrivalProbability(30));
    expect(decryptionArrivalProbability(100)).toBeLessThan(1);
  });
});

describe('decryptionArrivalReadings', () => {
  it('should read the two averages and their middle at each timeframe', () => {
    for (const { years, optimistic, pessimistic } of surveyAverages()) {
      expect(decryptionArrivalReadings(years)).toEqual({ middle: (optimistic + pessimistic) / 2, pessimistic, optimistic });
    }
  });

  it('should keep the middle between the two readings', () => {
    for (let years = 0; years <= 40; years += 1) {
      const { middle, pessimistic, optimistic } = decryptionArrivalReadings(years);
      expect(pessimistic).toBeLessThanOrEqual(middle);
      expect(middle).toBeLessThanOrEqual(optimistic);
      expect(middle).toBe(decryptionArrivalProbability(years));
    }
  });
});

describe('decryptionArrivalCurve', () => {
  it('should start at 0 on the survey year and end on the last timeframe', () => {
    const curve = decryptionArrivalCurve();
    expect(curve.map((horizon) => horizon.years)).toEqual([0, 5, 10, 15, 20, 30]);
    expect(curve[0]).toEqual({ years: 0, middle: 0, pessimistic: 0, optimistic: 0 });
  });
});

describe('the survey cited', () => {
  it('should count the experts who answered', () => {
    expect(DECRYPTION_HORIZON_RESPONDENTS).toBe(26);
    expect(DECRYPTION_HORIZON_SOURCE.publishedOn).toBe('2026-03');
  });
});

describe('decryptionArrivalYear', () => {
  it('should invert the cumulative probability within the surveyed timeframes', () => {
    for (const uniform of [0.001, 0.05, 0.25, 0.5, 0.75, decryptionArrivalProbability(30)]) {
      const year = decryptionArrivalYear(uniform);
      expect(year).toBeGreaterThan(DECRYPTION_HORIZON_SURVEY_YEAR);
      expect(year).toBeLessThanOrEqual(DECRYPTION_HORIZON_SURVEY_YEAR + 30);
      expect(decryptionArrivalProbability(year - DECRYPTION_HORIZON_SURVEY_YEAR)).toBeCloseTo(uniform, 12);
    }
  });

  it('should never arrive in a world past the last timeframe', () => {
    expect(decryptionArrivalYear((decryptionArrivalProbability(30) + 1) / 2)).toBe(Number.POSITIVE_INFINITY);
  });
});
