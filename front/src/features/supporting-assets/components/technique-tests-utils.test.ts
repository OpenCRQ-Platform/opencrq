import { describe, expect, it } from 'vitest';
import { heldPostureBand, heldSeverityBand, heldShare } from './technique-tests-utils';

describe('heldShare', () => {
  it('should score an asset holding 65 prevention results out of 163 at 40, in the weak band', () => {
    expect(heldShare({ held: 65, total: 163 })).toBe(40);
    expect(heldPostureBand({ held: 65, total: 163 })).toBe('weak');
  });

  it('should grade a share by the posture bands, 23 out of 100 falling under the weak band at 25', () => {
    expect(heldShare({ held: 23, total: 100 })).toBe(23);
    expect(heldPostureBand({ held: 23, total: 100 })).toBe('critical');
    expect(heldPostureBand({ held: 25, total: 100 })).toBe('weak');
    expect(heldSeverityBand({ held: 25, total: 100 })).toBe('high');
  });

  it('should paint a strong share at the safe end of the severity ramp', () => {
    expect(heldSeverityBand({ held: 30, total: 36 })).toBe('low');
  });
});
