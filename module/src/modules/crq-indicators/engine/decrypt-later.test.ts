import { describe, expect, it } from 'vitest';
import { readingsAtSensitivityEnd } from './decrypt-later';
import { decryptionArrivalReadings } from './decryption-horizon';

describe('readingsAtSensitivityEnd', () => {
  it('should read the demo research data, harvested in 2026 and sensitive for 8 years, at 33 % between 23.1 and 42.1 %', () => {
    const { endYear, readings } = readingsAtSensitivityEnd({ harvestYear: 2026, sensitivityLifetimeYears: 8 });
    expect(endYear).toBe(2034);
    expect(Math.round(readings.middle * 100)).toBe(33);
    expect(Math.round(readings.pessimistic * 1000) / 10).toBe(23.1);
    expect(Math.round(readings.optimistic * 1000) / 10).toBe(42.1);
  });

  it('should read data sensitive forever at the end of the curve, the share that never arrives within the survey left out', () => {
    const { endYear, readings } = readingsAtSensitivityEnd({ harvestYear: 2026, sensitivityLifetimeYears: null });
    expect(endYear).toBeNull();
    expect(readings).toEqual(decryptionArrivalReadings(30));
    expect(Math.round((1 - readings.middle) * 100)).toBe(13);
  });
});
