import { describe, expect, it } from 'vitest';
import type { ControlAsset, CountedCheck } from './control-assets';
import type { FindingListState } from '../supporting-assets/constants';
import { compareControlAssets, controlAssetFindingsOf, controlAssetToComplete, controlAssetVerdictOf, protectedAssetCount, protectedAssetsOf } from './control-assets';

const NOW = new Date('2026-12-06T12:00:00Z');
const daysAgo = (days: number): Date => new Date(NOW.getTime() - days * 86_400_000);

describe('controlAssetVerdictOf', () => {
  it('reads the verdict of the findings deciding the asset', () => {
    expect(controlAssetVerdictOf({ verdict: 'failed', expired: false })).toBe('failed');
    expect(controlAssetVerdictOf({ verdict: 'passed', expired: false })).toBe('passed');
  });

  it('expires a verdict whose observations are all past the validity, a failure included', () => {
    expect(controlAssetVerdictOf({ verdict: 'failed', expired: true })).toBe('expired');
  });

  it('reads an asset no counted finding reaches as untested', () => {
    expect(controlAssetVerdictOf(undefined)).toBe('untested');
  });
});

describe('controlAssetFindingsOf', () => {
  const check = (evidenceId: string, isExposed: boolean, days: number): CountedCheck => ({ evidenceId, isExposed, observedAt: daysAgo(days), ages: true });
  const defect = (evidenceId: string, days: number): CountedCheck => ({ evidenceId, isExposed: true, observedAt: daysAgo(days), ages: false });
  const listed = (entries: Array<[string, FindingListState, Array<string>?]>) =>
    new Map(entries.map(([id, listState, sources]) => [id, { listState, sources: sources ?? ['openaev'] }]));
  const THIRTY_DAYS_AGO = daysAgo(30);

  it('fails the asset on one fresh failing check of any member, worst finding winning', () => {
    const findings = controlAssetFindingsOf(
      [[check('a', false, 2)], [check('b', true, 3)]],
      listed([['a', 'passed'], ['b', 'applicable']]),
      THIRTY_DAYS_AGO,
    );
    expect(findings).toEqual({ result: 'failed', lastSeenAt: daysAgo(2), applicableFindingCount: 1, passedFindingCount: 1, sources: ['openaev'] });
  });

  it('passes the asset when every fresh check passed', () => {
    expect(controlAssetFindingsOf([[check('a', false, 2), check('b', false, 5)]], listed([['a', 'passed'], ['b', 'passed']]), THIRTY_DAYS_AGO))
      .toMatchObject({ result: 'passed', passedFindingCount: 2, applicableFindingCount: 0 });
  });

  it('reads only the fresh checks of a member that has one, as the asset filter lists them', () => {
    expect(controlAssetFindingsOf([[check('a', false, 2), check('old', true, 90)]], listed([['a', 'passed'], ['old', 'applicable']]), THIRTY_DAYS_AGO))
      .toMatchObject({ result: 'passed', applicableFindingCount: 0, passedFindingCount: 1 });
  });

  it('expires the asset whose checks all fell out of the validity, listing none of them', () => {
    expect(controlAssetFindingsOf([[check('old', true, 90)]], listed([['old', 'applicable']]), THIRTY_DAYS_AGO))
      .toEqual({ result: 'expired', lastSeenAt: daysAgo(90), applicableFindingCount: 0, passedFindingCount: 0, sources: ['openaev'] });
  });

  it('fails the asset on an open defect, whatever its age', () => {
    expect(controlAssetFindingsOf([[defect('defect', 90)]], listed([['defect', 'applicable', ['opencti']]]), THIRTY_DAYS_AGO))
      .toEqual({ result: 'failed', lastSeenAt: daysAgo(90), applicableFindingCount: 1, passedFindingCount: 0, sources: ['opencti'] });
  });

  it('ages nothing without a validity', () => {
    expect(controlAssetFindingsOf([[check('old', true, 900)]], listed([['old', 'applicable']]), null)).toMatchObject({ result: 'failed', applicableFindingCount: 1 });
  });

  it('reads an asset with no counted finding as untested', () => {
    expect(controlAssetFindingsOf([], new Map(), THIRTY_DAYS_AGO))
      .toEqual({ result: 'untested', lastSeenAt: null, applicableFindingCount: 0, passedFindingCount: 0, sources: [] });
  });
});

describe('compareControlAssets', () => {
  const asset = (supportingAssetId: string, result: NonNullable<ControlAsset['findings']>['result'], name: string | null, counts = true): ControlAsset => ({
    supportingAssetId,
    name,
    derivedName: null,
    counts,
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

  it('lists the assets whose findings do not count last, whatever those findings say', () => {
    const sorted = [asset('1', 'failed', 'a', false), asset('2', 'passed', 'b')].sort(compareControlAssets);
    expect(sorted.map((row) => row.supportingAssetId)).toEqual(['2', '1']);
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

describe('protectedAssetCount', () => {
  const estate = [{ categoryId: 'host' as const, assets: 5 }, { categoryId: 'identity' as const, assets: 3 }, { categoryId: 'web_application' as const, assets: 2 }];

  it('counts the estate assets of the families the control and its layers protect between them, once each', () => {
    expect(protectedAssetCount(estate, ['ADH'])).toBe(8);
    expect(protectedAssetCount(estate, ['ADH', 'APPH'])).toBe(10);
    expect(protectedAssetCount(estate, ['DIT', 'DIT-PQC'])).toBe(7);
  });

  it('counts nothing for a control that protects no family', () => {
    expect(protectedAssetCount(estate, ['NOT-A-CONTROL'])).toBe(0);
  });
});

describe('protectedAssetsOf', () => {
  const rows = [{ id: 'c', name: 'c', derivedName: null }, { id: 'a', name: 'a', derivedName: null }, { id: 'b', name: 'b', derivedName: null }];

  it('reads an asset with no counted finding as untested and lists the failing assets first', () => {
    const read = protectedAssetsOf(rows, new Map([['b', { result: 'failed' as const }], ['c', { result: 'passed' as const }]]));
    expect(read.map((row) => [row.supportingAssetId, row.result])).toEqual([['b', 'failed'], ['a', 'untested'], ['c', 'passed']]);
  });
});
