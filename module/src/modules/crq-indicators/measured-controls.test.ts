import { describe, expect, it } from 'vitest';
import type { MeasuredAssetVerdict } from '../controls/capability/measured-coverage';
import type { MeasurableControl } from './measured-controls';
import { withMeasuredCoverage } from './measured-controls';

const control = (capabilityExternalId: string, strengthRung: MeasurableControl['strengthRung'] = 'L0'): MeasurableControl => ({
  capabilityExternalId,
  strengthRung,
});

describe('withMeasuredCoverage', () => {
  it('counts the post-quantum control on the scenario\'s data carriers and lifts it off absent on a pass', async () => {
    const verdicts: Array<{ verdict: MeasuredAssetVerdict }> = [{ verdict: 'passed' }, { verdict: 'failed' }, { verdict: null }];
    const [pqc, tls] = await withMeasuredCoverage([control('PQC'), control('TLS', 'L2')], () => Promise.resolve(verdicts));
    expect(pqc).toEqual({ capabilityExternalId: 'PQC', strengthRung: 'L1', measured: { assets: 3, passed: 1, failed: 1 } });
    expect(tls).toEqual(control('TLS', 'L2'));
  });

  it('reads no verdict when no measured control is in the run', async () => {
    const read = (): Promise<Array<{ verdict: MeasuredAssetVerdict }>> => Promise.reject(new Error('read'));
    await expect(withMeasuredCoverage([control('TLS', 'L2')], read)).resolves.toEqual([control('TLS', 'L2')]);
  });
});
