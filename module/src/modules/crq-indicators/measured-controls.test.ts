import { describe, expect, it } from 'vitest';
import type { MeasuredAsset } from '../controls/capability/measured-coverage';
import type { MeasurableControl } from './measured-controls';
import { withMeasuredCoverage } from './measured-controls';

const control = (capabilityExternalId: string, strengthRung: MeasurableControl['strengthRung'] = 'L0'): MeasurableControl => ({
  capabilityExternalId,
  strengthRung,
});

describe('withMeasuredCoverage', () => {
  it('counts the post-quantum layer on the scenario\'s data carriers and lifts it off absent on a pass', async () => {
    const verdicts: Array<MeasuredAsset> = [
      { verdict: 'passed', thirdPartyIds: [] },
      { verdict: 'failed', thirdPartyIds: [] },
      { verdict: 'failed', thirdPartyIds: ['third-party-a'] },
      { verdict: null, thirdPartyIds: [] },
    ];
    const [pqc, tls] = await withMeasuredCoverage([control('TLS-PQC'), control('TLS', 'L2')], () => Promise.resolve(verdicts));
    expect(pqc).toEqual({
      capabilityExternalId: 'TLS-PQC',
      strengthRung: 'L1',
      measured: { assets: 4, passed: 1, failed: 2, failedEndpoints: 1, failedByThirdParty: [{ thirdPartyId: 'third-party-a', failed: 1 }] },
    });
    expect(tls).toEqual(control('TLS', 'L2'));
  });

  it('reads no verdict when no measured control is in the run', async () => {
    const read = (): Promise<Array<MeasuredAsset>> => Promise.reject(new Error('read'));
    await expect(withMeasuredCoverage([control('TLS', 'L2')], read)).resolves.toEqual([control('TLS', 'L2')]);
  });
});
