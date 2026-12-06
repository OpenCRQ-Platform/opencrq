import { describe, expect, it } from 'vitest';
import type { InjectorCarrier } from '../controls/capability/measured-coverage';
import type { MeasurableControl } from './measured-controls';
import { TLS_PQC_REACH } from '../controls/capability/measured-coverage';
import { withMeasuredCoverage } from './measured-controls';

const control = (capabilityExternalId: string, strengthRung: MeasurableControl['strengthRung'] = 'L0'): MeasurableControl => ({
  capabilityExternalId,
  strengthRung,
});

const RECENT = new Date('2026-12-01T00:00:00Z');
const OLD = new Date('2026-01-01T00:00:00Z');
const isFresh = (checkedAt: Date | null) => checkedAt !== null && checkedAt >= new Date('2026-11-01T00:00:00Z');

const carrier = (supportingAssetId: string, verdict: InjectorCarrier['verdict'], thirdPartyIds: Array<string> = [], checkedAt: Date | null = RECENT): InjectorCarrier =>
  ({ supportingAssetId, verdict, checkedAt: verdict === null ? null : checkedAt, thirdPartyIds });

describe('withMeasuredCoverage', () => {
  it('counts the post-quantum layer on the scenario\'s data carriers at the reach of its check, and lifts it off absent on a pass', async () => {
    const verdicts = [
      carrier('portal', 'passed'),
      carrier('storage', 'failed'),
      carrier('endpoint', 'failed', ['third-party-a']),
      carrier('archive', null),
    ];
    const [pqc, tls] = await withMeasuredCoverage([control('DIT-PQC'), control('DIT', 'L2')], () => Promise.resolve(verdicts), isFresh);
    expect(pqc).toEqual({
      capabilityExternalId: 'DIT-PQC',
      strengthRung: 'L1',
      measured: {
        assets: 4, passed: 1, failed: 2, reach: TLS_PQC_REACH, failedEndpoints: 1, failedByThirdParty: [{ thirdPartyId: 'third-party-a', failed: 1 }],
      },
    });
    expect(tls).toEqual(control('DIT', 'L2'));
  });

  it('counts a verdict older than the validity of a test result as untested', async () => {
    const [pqc] = await withMeasuredCoverage(
      [control('DIT-PQC', 'L1')],
      () => Promise.resolve([carrier('portal', 'passed', [], OLD), carrier('storage', 'failed', [], OLD), carrier('gateway', 'passed')]),
      isFresh,
    );
    expect(pqc.measured).toEqual({ assets: 3, passed: 1, failed: 0, reach: TLS_PQC_REACH });
  });

  it('reads no verdict when no measured control is in the run', async () => {
    const read = (): Promise<Array<InjectorCarrier>> => Promise.reject(new Error('read'));
    await expect(withMeasuredCoverage([control('DIT', 'L2')], read, isFresh)).resolves.toEqual([control('DIT', 'L2')]);
  });
});
