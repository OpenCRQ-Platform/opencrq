import { describe, expect, it } from 'vitest';
import { AttackOutcome_Espionage } from '../attack-outcomes/data/attack-outcomes-ids';
import {
  DATA_SENSITIVITY_MAX_YEARS,
  dataSensitivityLifetimeOf,
  HARVEST_NOW_DECRYPT_LATER_TEMPLATE,
  RISK_SCENARIO_TEMPLATES,
  scaleLossDriversBySensitivity,
  stillSensitiveShare,
} from './data-sensitivity-lifetime';

describe('stillSensitiveShare', () => {
  it('keeps the whole loss when the data can be decrypted today', () => {
    expect(stillSensitiveShare({ sensitivityLifetimeYears: 10, decryptionHorizonYears: 0 })).toBe(1);
  });

  it('keeps the share of data still sensitive at the horizon', () => {
    expect(stillSensitiveShare({ sensitivityLifetimeYears: 10, decryptionHorizonYears: 8 })).toBeCloseTo(0.2, 12);
    expect(stillSensitiveShare({ sensitivityLifetimeYears: 25, decryptionHorizonYears: 5 })).toBeCloseTo(0.8, 12);
  });

  it('prices no loss once the horizon reaches the lifetime', () => {
    expect(stillSensitiveShare({ sensitivityLifetimeYears: 5, decryptionHorizonYears: 5 })).toBe(0);
    expect(stillSensitiveShare({ sensitivityLifetimeYears: 5, decryptionHorizonYears: 12 })).toBe(0);
  });

  it('never leaves [0, 1], whatever a malformed figure says', () => {
    expect(stillSensitiveShare({ sensitivityLifetimeYears: 0, decryptionHorizonYears: 0 })).toBe(0);
    expect(stillSensitiveShare({ sensitivityLifetimeYears: 10, decryptionHorizonYears: -3 })).toBe(1);
  });
});

describe('dataSensitivityLifetimeOf', () => {
  it('is null for a scenario that states neither figure, as every existing one', () => {
    expect(dataSensitivityLifetimeOf({})).toBeNull();
    expect(dataSensitivityLifetimeOf({ sensitivityLifetimeYears: null, decryptionHorizonYears: null })).toBeNull();
  });

  it('is null when only one figure is there', () => {
    expect(dataSensitivityLifetimeOf({ sensitivityLifetimeYears: 10, decryptionHorizonYears: null })).toBeNull();
  });

  it('carries both figures when both are set, a zero horizon included', () => {
    expect(dataSensitivityLifetimeOf({ sensitivityLifetimeYears: 10, decryptionHorizonYears: 0 }))
      .toEqual({ sensitivityLifetimeYears: 10, decryptionHorizonYears: 0 });
  });
});

describe('scaleLossDriversBySensitivity', () => {
  const drivers = [{ min: 100_000, likely: 400_000, max: 2_000_000 }, { min: 1000, likely: 5000, max: 90_000 }];

  it('returns the drivers untouched, the same array, without a lifetime', () => {
    expect(scaleLossDriversBySensitivity(drivers, null)).toBe(drivers);
  });

  it('scales every bound of every driver by the share still sensitive', () => {
    const scaled = scaleLossDriversBySensitivity(drivers, { sensitivityLifetimeYears: 10, decryptionHorizonYears: 5 });
    expect(scaled).toEqual([{ min: 50_000, likely: 200_000, max: 1_000_000 }, { min: 500, likely: 2500, max: 45_000 }]);
  });

  it('keeps a driver\'s other fields', () => {
    const [scaled] = scaleLossDriversBySensitivity([{ id: 'x', min: 10, likely: 20, max: 40 }], { sensitivityLifetimeYears: 4, decryptionHorizonYears: 1 });
    expect(scaled).toEqual({ id: 'x', min: 7.5, likely: 15, max: 30 });
  });

  it('prices nothing past the lifetime', () => {
    const scaled = scaleLossDriversBySensitivity(drivers, { sensitivityLifetimeYears: 3, decryptionHorizonYears: 10 });
    expect(scaled.every((driver) => driver.min === 0 && driver.likely === 0 && driver.max === 0)).toBe(true);
  });
});

describe('HARVEST_NOW_DECRYPT_LATER_TEMPLATE', () => {
  it('prices the Espionage outcome with a horizon short of the lifetime', () => {
    expect(HARVEST_NOW_DECRYPT_LATER_TEMPLATE.attackOutcomeCatalogId).toBe(AttackOutcome_Espionage);
    expect(HARVEST_NOW_DECRYPT_LATER_TEMPLATE.decryptionHorizonYears).toBeLessThan(HARVEST_NOW_DECRYPT_LATER_TEMPLATE.sensitivityLifetimeYears);
    expect(HARVEST_NOW_DECRYPT_LATER_TEMPLATE.sensitivityLifetimeYears).toBeLessThanOrEqual(DATA_SENSITIVITY_MAX_YEARS);
  });

  it('is listed among the templates under a unique key', () => {
    expect(RISK_SCENARIO_TEMPLATES).toContain(HARVEST_NOW_DECRYPT_LATER_TEMPLATE);
    expect(new Set(RISK_SCENARIO_TEMPLATES.map((template) => template.key)).size).toBe(RISK_SCENARIO_TEMPLATES.length);
  });
});
