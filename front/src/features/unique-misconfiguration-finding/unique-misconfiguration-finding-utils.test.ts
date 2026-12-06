import { describe, expect, it } from 'vitest';
import type { MisconfigurationFixLeverRow, UniqueMisconfigurationEvent } from './unique-misconfiguration-finding-utils';
import { failingAssetsOf, fixLeversTotalOf, historyEntriesOf } from './unique-misconfiguration-finding-utils';

const amount = (mean: number, failingAssets = 2): MisconfigurationFixLeverRow['lever'] => ({ state: 'amount', failingAssets, mean, p10: null, p90: null });

describe('fixLeversTotalOf', () => {
  it('should add the tenant\'s and the third parties\' levers and count each scenario once', () => {
    expect(fixLeversTotalOf([
      { id: 's1', lever: amount(1_900_000) },
      { id: 's1', lever: amount(395_000, 1) },
      { id: 's2', lever: amount(340_000) },
    ])).toEqual({ state: 'amount', mean: 2_635_000, scenarios: 2 });
  });

  it('should read the state the rows agree on when none is priced', () => {
    expect(fixLeversTotalOf([{ id: 's1', lever: { state: 'zero', failingAssets: 2 } }, { id: 's2', lever: { state: 'not-computed' } }])).toEqual({ state: 'zero' });
    expect(fixLeversTotalOf([{ id: 's1', lever: { state: 'no-ale' } }])).toEqual({ state: 'not-computed' });
    expect(fixLeversTotalOf([{ id: 's1', lever: { state: 'no-rule' } }])).toEqual({ state: 'none' });
    expect(fixLeversTotalOf([])).toEqual({ state: 'none' });
  });
});

describe('failingAssetsOf', () => {
  it('should read the failing assets the run priced, else the affected assets of the row', () => {
    expect(failingAssetsOf({ lever: amount(10, 6), affectedAssets: 4 })).toBe(6);
    expect(failingAssetsOf({ lever: { state: 'not-measured' }, affectedAssets: 4 })).toBe(4);
  });
});

describe('historyEntriesOf', () => {
  const event: UniqueMisconfigurationEvent = {
    id: 'e2',
    evidenceId: 'f1',
    supportingAssetId: 'a1',
    assetName: 'Gateway',
    assetDerivedName: null,
    port: 443,
    stateChangedAt: new Date('2026-12-01T10:00:00Z'),
    observedAt: null,
    state: 'dismissed',
    reason: 'accepted',
    dismissalType: null,
    dismissalReasonCode: null,
    changedByUserId: null,
    changedByUserName: null,
    origin: 'not_exposed',
    previous: { state: 'applicable', origin: 'exposed', stateChangedAt: new Date('2026-11-01T10:00:00Z') },
  };

  it('should read an event and the change it followed as two history rows of one finding', () => {
    const { entry, previous } = historyEntriesOf(event);

    expect(entry).toMatchObject({ id: 'e2', state: 'dismissed', origin: 'not_exposed', reason: 'accepted' });
    expect(previous).toMatchObject({ state: 'applicable', origin: 'exposed' });
  });

  it('should read the first report of a finding with nothing before it', () => {
    expect(historyEntriesOf({ ...event, previous: null }).previous).toBeNull();
  });
});
