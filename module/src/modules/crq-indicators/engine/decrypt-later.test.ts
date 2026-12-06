import { describe, expect, it } from 'vitest';
import { readingsAtSensitivityEnd, sharePricedUnderAnotherLifetime } from './decrypt-later';
import { decryptionArrivalReadings } from './decryption-horizon';

describe('readingsAtSensitivityEnd', () => {
  it('should read the demo research data, harvested in 2026 and sensitive for 8 years, at 33 % between 23.1 and 42.1 %', () => {
    const { endYear, readings } = readingsAtSensitivityEnd({ harvestYear: 2026, sensitivityLifetimeYears: 8 });
    expect(endYear).toBe(2034);
    expect(Math.round(readings.middle * 100)).toBe(33);
    expect(Math.round(readings.pessimistic * 1000) / 10).toBe(23.1);
    expect(Math.round(readings.optimistic * 1000) / 10).toBe(42.1);
  });

  it('should read an end of sensitivity past the survey at the end of the curve, its year kept', () => {
    const { endYear, readings } = readingsAtSensitivityEnd({ harvestYear: 2026, sensitivityLifetimeYears: 34 });
    expect(endYear).toBe(2060);
    expect(readings).toEqual(decryptionArrivalReadings(30));
  });

  it('should read data sensitive forever at the end of the curve, the share that never arrives within the survey left out', () => {
    const { endYear, readings } = readingsAtSensitivityEnd({ harvestYear: 2026, sensitivityLifetimeYears: null });
    expect(endYear).toBeNull();
    expect(readings).toEqual(decryptionArrivalReadings(30));
    expect(Math.round((1 - readings.middle) * 100)).toBe(13);
  });
});

describe('sharePricedUnderAnotherLifetime', () => {
  const research = { harvestYear: 2026, sensitivityLifetimeYears: 8 };
  const middleAt = (sensitivityLifetimeYears: number) => readingsAtSensitivityEnd({ harvestYear: 2026, sensitivityLifetimeYears }).readings.middle;

  it('should accept a share within the draw of the lifetime it is read at', () => {
    expect(sharePricedUnderAnotherLifetime(research, middleAt(8) + 1 / 10_000, 10_000)).toBe(false);
  });

  it('should tell a share priced under a lifetime one year away', () => {
    expect(sharePricedUnderAnotherLifetime(research, middleAt(7), 10_000)).toBe(true);
    expect(sharePricedUnderAnotherLifetime(research, middleAt(9), 10_000)).toBe(true);
  });
});
