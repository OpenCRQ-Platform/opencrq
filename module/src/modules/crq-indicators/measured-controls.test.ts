import { describe, expect, it } from 'vitest';
import type { MeasuredCarrierReading } from '../controls/capability/measured-coverage';
import type { MeasurableControl } from './measured-controls';
import { withMeasuredCoverage } from './measured-controls';

const control = (capabilityExternalId: string, strengthRung: MeasurableControl['strengthRung'] = 'L0'): MeasurableControl => ({
  capabilityExternalId,
  strengthRung,
});

const DIT_PQC = { capabilityId: 'dit-pqc', capabilityExternalId: 'DIT-PQC', reach: 0.8 };

const carrier = (supportingAssetId: string, verdict: MeasuredCarrierReading['verdict'], thirdPartyIds: Array<string> = [], expired = false): MeasuredCarrierReading =>
  ({ supportingAssetId, verdict, expired, thirdPartyIds });

describe('withMeasuredCoverage', () => {
  it('counts a measured layer on the scenario\'s data carriers at the reach its mapping gives, and lifts it off absent on a pass', async () => {
    const verdicts = [
      carrier('portal', 'passed'),
      carrier('storage', 'failed'),
      carrier('endpoint', 'failed', ['third-party-a']),
      carrier('archive', null),
    ];
    const [pqc, tls] = await withMeasuredCoverage([control('DIT-PQC'), control('DIT', 'L2')], [DIT_PQC], () => Promise.resolve(verdicts));
    expect(pqc).toEqual({
      capabilityExternalId: 'DIT-PQC',
      strengthRung: 'L1',
      measured: {
        assets: 4, passed: 1, failed: 2, reach: 0.8, failedEndpoints: 1, failedByThirdParty: [{ thirdPartyId: 'third-party-a', failed: 1 }],
      },
    });
    expect(tls).toEqual(control('DIT', 'L2'));
  });

  it('counts an expired verdict as untested', async () => {
    const [pqc] = await withMeasuredCoverage(
      [control('DIT-PQC', 'L1')],
      [DIT_PQC],
      () => Promise.resolve([carrier('portal', 'passed', [], true), carrier('storage', 'failed', [], true), carrier('gateway', 'passed')]),
    );
    expect(pqc.measured).toEqual({ assets: 3, passed: 1, failed: 0, reach: 0.8 });
  });

  it('reads no verdict when no measured control is in the run', async () => {
    const read = (): Promise<Array<MeasuredCarrierReading>> => Promise.reject(new Error('read'));
    await expect(withMeasuredCoverage([control('DIT', 'L2')], [DIT_PQC], read)).resolves.toEqual([control('DIT', 'L2')]);
  });

  it('measures whatever control the mapping says, at its reach', async () => {
    const [dit] = await withMeasuredCoverage(
      [control('DIT', 'L2')],
      [{ capabilityId: 'dit', capabilityExternalId: 'DIT', reach: 0.5 }],
      () => Promise.resolve([carrier('portal', 'passed')]),
    );
    expect(dit.measured).toEqual({ assets: 1, passed: 1, failed: 0, reach: 0.5 });
  });
});
