import { describe, expect, it } from 'vitest';
import { POC_CONFIG, RANSOMWARE_CONSTANTS, REFERENCE_CONFIG, REFERENCE_KEYS } from './constants';

const referenceNames: ReadonlyArray<string> = REFERENCE_KEYS;

describe('ransomware constants', () => {
  it('marks every value absent from the reference model as a judgment or a sourced value', () => {
    for (const [name, constant] of Object.entries(RANSOMWARE_CONSTANTS).filter(([candidate]) => !referenceNames.includes(candidate))) {
      expect(['judgment', 'sourced'], name).toContain(constant.kind);
    }
  });

  it('marks every reference model value as reference', () => {
    for (const [name, constant] of Object.entries(RANSOMWARE_CONSTANTS).filter(([candidate]) => referenceNames.includes(candidate))) {
      expect(constant.kind, name).toBe('reference');
    }
  });

  it('lists only keys that exist', () => {
    for (const key of REFERENCE_KEYS) {
      expect(Object.keys(RANSOMWARE_CONSTANTS)).toContain(key);
    }
  });

  it('has every departure off in the reference configuration and on in the proof of concept', () => {
    expect(Object.values(REFERENCE_CONFIG.departures).every((on) => !on)).toBe(true);
    expect(Object.values(POC_CONFIG.departures).every((on) => on)).toBe(true);
  });

  it('gives each Patch Management rung a remediation range shorter than the one before and than the default', () => {
    const ranges = RANSOMWARE_CONSTANTS.patchRemediationDays.value;
    const default_ = RANSOMWARE_CONSTANTS.remediationDays.value;
    expect(RANSOMWARE_CONSTANTS.patchRemediationDays.kind).toBe('judgment');
    let previous = default_;
    for (const rung of ['L1', 'L2', 'L3'] as const) {
      for (const bound of ['min', 'likely', 'max'] as const) {
        expect(ranges[rung][bound], `${rung} ${bound}`).toBeLessThan(previous[bound]);
      }
      previous = ranges[rung];
    }
  });

  it('reads every Patch Management rung as a mean window above the deadline or median its population is anchored to', () => {
    const { L1, L2, L3 } = RANSOMWARE_CONSTANTS.patchRemediationDays.value;
    const pertMean = ({ min, likely, max }: { min: number, likely: number, max: number }): number => (min + 4 * likely + max) / 6;
    expect(pertMean(L1)).toBeGreaterThan(43);
    expect(pertMean(L2)).toBeGreaterThan(14);
    expect(pertMean(L3)).toBeGreaterThan(14);
    expect(pertMean(RANSOMWARE_CONSTANTS.remediationDays.value)).toBeGreaterThan(pertMean(L1));
  });

  it('defaults to the product of the preventing controls of a step technique', () => {
    expect(REFERENCE_CONFIG.parameters.stepCombination).toBe('product');
    expect(POC_CONFIG.parameters.stepCombination).toBe('product');
  });
});
