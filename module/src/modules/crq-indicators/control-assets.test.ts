import { describe, expect, it } from 'vitest';
import type { ControlAsset, CountedCheck } from './control-assets';
import type { FindingListState } from '../supporting-assets/constants';
import { compareControlAssets, controlAssetFindingsOf, controlAssetToComplete, controlAssetVerdictOf } from './control-assets';

const NOW = new Date('2026-12-06T12:00:00Z');
const daysAgo = (days: number): Date => new Date(NOW.getTime() - days * 86_400_000);

const test = (verdict: 'passed' | 'failed' | 'skipped', days: number, injectId = `inject-${verdict}-${days}`) => ({
  verdict,
  checkedAt: daysAgo(days),
  injectId,
});

const NO_EXPIRY = { measuredValidityDays: null };
const THIRTY_DAYS = { measuredValidityDays: 30 };

describe('controlAssetVerdictOf', () => {
  it('fails an asset on a fresh failure of any reading, even beside a later pass', () => {
    const failure = test('failed', 5);
    expect(controlAssetVerdictOf([], [test('passed', 1), failure], NO_EXPIRY, NOW)).toEqual({ verdict: 'failed', test: failure });
  });

  it('passes an asset whose fresh verdicts all passed, on the latest of them', () => {
    const latest = test('passed', 1);
    expect(controlAssetVerdictOf([], [test('passed', 9), latest], NO_EXPIRY, NOW)).toEqual({ verdict: 'passed', test: latest });
  });

  it('expires a verdict older than the validity, a failure included', () => {
    const old = test('failed', 41);
    expect(controlAssetVerdictOf([old], [old], THIRTY_DAYS, NOW)).toEqual({ verdict: 'expired', test: old });
  });

  it('keeps a verdict of any age with no validity set', () => {
    expect(controlAssetVerdictOf([], [test('failed', 400)], NO_EXPIRY, NOW).verdict).toBe('failed');
  });

  it('reads an asset reached only by skipped runs as untested, with the latest of them', () => {
    const skip = test('skipped', 2);
    expect(controlAssetVerdictOf([skip], [], NO_EXPIRY, NOW)).toEqual({ verdict: 'untested', test: skip });
  });

  it('reads an asset no test reached as untested, with no test', () => {
    expect(controlAssetVerdictOf([], [], NO_EXPIRY, NOW)).toEqual({ verdict: 'untested', test: null });
  });
});

describe('controlAssetFindingsOf', () => {
  const check = (evidenceId: string, isExposed: boolean, days: number): CountedCheck => ({ evidenceId, isExposed, observedAt: daysAgo(days) });
  const listed = (entries: Array<[string, FindingListState, Array<string>?]>) =>
    new Map(entries.map(([id, listState, sources]) => [id, { listState, sources: sources ?? ['openaev'] }]));
  const THIRTY_DAYS_AGO = daysAgo(30);

  it('fails the asset on one fresh failing check of any member, worst finding winning', () => {
    const findings = controlAssetFindingsOf(
      [[check('a', false, 2)], [check('b', true, 3)]],
      [],
      listed([['a', 'passed'], ['b', 'applicable']]),
      THIRTY_DAYS_AGO,
    );
    expect(findings).toEqual({ result: 'failed', lastSeenAt: daysAgo(2), applicableFindingCount: 1, passedFindingCount: 1, sources: ['openaev'] });
  });

  it('passes the asset when every fresh check passed', () => {
    expect(controlAssetFindingsOf([[check('a', false, 2), check('b', false, 5)]], [], listed([['a', 'passed'], ['b', 'passed']]), THIRTY_DAYS_AGO))
      .toMatchObject({ result: 'passed', passedFindingCount: 2, applicableFindingCount: 0 });
  });

  it('reads only the fresh checks of a member that has one, as the asset filter lists them', () => {
    expect(controlAssetFindingsOf([[check('a', false, 2), check('old', true, 90)]], [], listed([['a', 'passed'], ['old', 'applicable']]), THIRTY_DAYS_AGO))
      .toMatchObject({ result: 'passed', applicableFindingCount: 0, passedFindingCount: 1 });
  });

  it('expires the asset whose checks all fell out of the validity, listing none of them', () => {
    expect(controlAssetFindingsOf([[check('old', true, 90)]], [], listed([['old', 'applicable']]), THIRTY_DAYS_AGO))
      .toEqual({ result: 'expired', lastSeenAt: daysAgo(90), applicableFindingCount: 0, passedFindingCount: 0, sources: ['openaev'] });
  });

  it('fails the asset on an applicable defect no run reports passed', () => {
    expect(controlAssetFindingsOf([[]], ['defect'], listed([['defect', 'applicable', ['opencti']]]), THIRTY_DAYS_AGO))
      .toEqual({ result: 'failed', lastSeenAt: null, applicableFindingCount: 1, passedFindingCount: 0, sources: ['opencti'] });
  });

  it('reads an asset with no counted finding as untested', () => {
    expect(controlAssetFindingsOf([], [], new Map(), THIRTY_DAYS_AGO))
      .toEqual({ result: 'untested', lastSeenAt: null, applicableFindingCount: 0, passedFindingCount: 0, sources: [] });
  });
});

describe('compareControlAssets', () => {
  const asset = (supportingAssetId: string, result: NonNullable<ControlAsset['findings']>['result'], name: string | null): ControlAsset => ({
    supportingAssetId,
    name,
    derivedName: null,
    findings: { result, lastSeenAt: null, applicableFindingCount: 0, passedFindingCount: 0, sources: [] },
    scenarios: [],
    openaevEndpoint: null,
    toComplete: null,
  });

  it('lists the failing assets first, then the expired, untested and passing ones, each by name', () => {
    const sorted = [asset('1', 'passed', 'a'), asset('2', 'untested', 'b'), asset('3', 'failed', 'z'), asset('4', 'failed', 'c'), asset('5', 'expired', 'd')]
      .sort(compareControlAssets);
    expect(sorted.map((row) => row.supportingAssetId)).toEqual(['4', '3', '5', '2', '1']);
  });
});

describe('controlAssetToComplete', () => {
  const LINK = { id: 'link', primaryAssetName: 'Customer records' };
  const nothingMissing = { tested: true, internetFacing: true, linkedToData: true, unqualifiedLinks: [], exposureToSet: false };

  it('links a tested internet-facing asset linked to no data', () => {
    expect(controlAssetToComplete({ ...nothingMissing, linkedToData: false })).toEqual({ action: 'link' });
  });

  it('proposes no link for an untested or not internet-facing asset linked to no data', () => {
    expect(controlAssetToComplete({ ...nothingMissing, linkedToData: false, tested: false })).toBeNull();
    expect(controlAssetToComplete({ ...nothingMissing, linkedToData: false, internetFacing: false })).toBeNull();
  });

  it('chooses the role of a link with none before setting the exposure', () => {
    expect(controlAssetToComplete({ ...nothingMissing, unqualifiedLinks: [LINK], exposureToSet: true })).toEqual({ action: 'role', links: [LINK] });
  });

  it('sets the exposure of a carrier whose exposure is to set', () => {
    expect(controlAssetToComplete({ ...nothingMissing, exposureToSet: true })).toEqual({ action: 'exposure' });
  });

  it('leaves an asset that misses nothing', () => {
    expect(controlAssetToComplete(nothingMissing)).toBeNull();
  });
});
