import { describe, expect, it } from 'vitest';
import { OPENAEV_PLATFORM_TYPE_CONTROLS, openaevPlatformTypeControls } from './platform-type-controls';

describe('openaevPlatformTypeControls', () => {
  it.each(Object.entries(OPENAEV_PLATFORM_TYPE_CONTROLS))('gives the controls %s maps to', (platformType, controls) => {
    expect(openaevPlatformTypeControls(platformType)).toEqual(controls);
  });

  it('gives no control for a platform type the table does not name', () => {
    expect(openaevPlatformTypeControls('toString')).toEqual([]);
  });

  it('gives a single control to an EDR and to a SOAR, and the three of an XDR', () => {
    expect(openaevPlatformTypeControls('EDR')).toEqual(['EDR']);
    expect(openaevPlatformTypeControls('SOAR')).toEqual(['SOC']);
    expect(openaevPlatformTypeControls('XDR')).toEqual(['EDR', 'NDR', 'SEG']);
  });
});
