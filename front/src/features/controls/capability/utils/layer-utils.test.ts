import { describe, expect, it } from 'vitest';
import { layerWarningOf } from './layer-utils';

describe('layerWarningOf', () => {
  it('should warn of a layer in place under a control declared absent or never declared', () => {
    expect(layerWarningOf({ strengthRung: 'L1', coverageBucket: 'L2' }, null)).toBe('control-absent');
    expect(layerWarningOf({ strengthRung: 'L1', coverageBucket: 'L2' }, { strengthRung: 'L0', coverageBucket: 'L3' })).toBe('control-absent');
    expect(layerWarningOf({ strengthRung: 'L1', coverageBucket: 'L2' }, { strengthRung: 'L2', coverageBucket: 'L0' })).toBe('control-absent');
  });

  it('should warn of a layer covering more than its control', () => {
    expect(layerWarningOf({ strengthRung: 'L3', coverageBucket: 'L3' }, { strengthRung: 'L2', coverageBucket: 'L2' })).toBe('above-control-coverage');
  });

  it('should say nothing of a layer absent, never declared, or within its control', () => {
    expect(layerWarningOf(null, null)).toBeNull();
    expect(layerWarningOf({ strengthRung: 'L0', coverageBucket: 'L3' }, null)).toBeNull();
    expect(layerWarningOf({ strengthRung: 'L3', coverageBucket: 'L2' }, { strengthRung: 'L1', coverageBucket: 'L2' })).toBeNull();
  });
});
