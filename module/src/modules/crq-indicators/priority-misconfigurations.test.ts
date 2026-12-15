import { describe, expect, it } from 'vitest';
import type { RankedMisconfiguration } from './priority-misconfigurations';
import { carriedDataValueOf, comparePriorityMisconfigurations } from './priority-misconfigurations';

const finding = (id: string, values: Partial<RankedMisconfiguration> = {}): RankedMisconfiguration => ({
  id,
  name: 'portal',
  derivedName: null,
  kind: 'no_hybrid_key_exchange',
  port: 443,
  gain: { state: 'not-computed' },
  dataValue: { confidentiality: null, sensitivityLifetimeYears: 5, scenarioCount: 1 },
  ...values,
});

const amount = (mean: number) => ({ state: 'amount' as const, failingAssets: 1, mean, p10: null, p90: null });

describe('comparePriorityMisconfigurations', () => {
  it('should put the largest gain first and an unpriced one last', () => {
    const ranked = [
      finding('a', { gain: { state: 'no-ale' } }),
      finding('b', { gain: amount(100) }),
      finding('c', { gain: amount(900) }),
    ].sort(comparePriorityMisconfigurations);

    expect(ranked.map((row) => row.id)).toEqual(['c', 'b', 'a']);
  });

  it('should put a misconfiguration of an asset passing the check below every other, unpriced ones included', () => {
    const ranked = [
      finding('a', { gain: { state: 'asset-passes' }, dataValue: { confidentiality: 'very_high', sensitivityLifetimeYears: null, scenarioCount: 9 } }),
      finding('b', { gain: { state: 'not-computed' } }),
      finding('c', { gain: amount(100) }),
    ].sort(comparePriorityMisconfigurations);

    expect(ranked.map((row) => row.id)).toEqual(['c', 'b', 'a']);
  });

  it('should break a tie of gains by the confidentiality, then the lifetime, then the scenarios of the data carried', () => {
    const ranked = [
      finding('a', { gain: amount(100), dataValue: { confidentiality: 'high', sensitivityLifetimeYears: 30, scenarioCount: 4 } }),
      finding('b', { gain: amount(100), dataValue: { confidentiality: 'very_high', sensitivityLifetimeYears: 1, scenarioCount: 1 } }),
      finding('c', { gain: amount(100), dataValue: { confidentiality: 'high', sensitivityLifetimeYears: null, scenarioCount: 1 } }),
      finding('d', { gain: amount(100), dataValue: { confidentiality: 'high', sensitivityLifetimeYears: 30, scenarioCount: 2 } }),
      finding('e', { gain: amount(100), dataValue: { confidentiality: null, sensitivityLifetimeYears: null, scenarioCount: 9 } }),
    ].sort(comparePriorityMisconfigurations);

    expect(ranked.map((row) => row.id)).toEqual(['b', 'c', 'a', 'd', 'e']);
  });

  it('should rank data with no confidentiality set before data rated not applicable', () => {
    const ranked = [
      finding('a', { gain: amount(100), dataValue: { confidentiality: 'not_applicable', sensitivityLifetimeYears: null, scenarioCount: 1 } }),
      finding('b', { gain: amount(100), dataValue: { confidentiality: null, sensitivityLifetimeYears: null, scenarioCount: 1 } }),
      finding('c', { gain: amount(100), dataValue: { confidentiality: 'low', sensitivityLifetimeYears: null, scenarioCount: 1 } }),
    ].sort(comparePriorityMisconfigurations);

    expect(ranked.map((row) => row.id)).toEqual(['c', 'b', 'a']);
  });

  it('should order equal gains and data by asset, its derived name standing in, then defect, port and id', () => {
    const ranked = [
      finding('e', { name: 'vpn', port: 8443 }),
      finding('d', { name: 'vpn', port: 443 }),
      finding('c', { name: 'vpn', kind: 'legacy_protocol', port: 443 }),
      finding('b', { name: null, derivedName: 'api' }),
      finding('a', { name: null, derivedName: 'api' }),
    ].sort(comparePriorityMisconfigurations);

    expect(ranked.map((row) => row.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});

describe('carriedDataValueOf', () => {
  it('should read the highest confidentiality and the longest lifetime of the primary assets carried', () => {
    expect(carriedDataValueOf([
      { confidentiality: 'medium', sensitivityLifetimeYears: 12 },
      { confidentiality: 'very_high', sensitivityLifetimeYears: 3 },
      { confidentiality: null, sensitivityLifetimeYears: 7 },
    ], 2)).toEqual({ confidentiality: 'very_high', sensitivityLifetimeYears: 12, scenarioCount: 2 });
  });

  it('should read a primary asset with no lifetime as sensitive forever', () => {
    expect(carriedDataValueOf([{ confidentiality: null, sensitivityLifetimeYears: 12 }, { confidentiality: null, sensitivityLifetimeYears: null }], 1))
      .toEqual({ confidentiality: null, sensitivityLifetimeYears: null, scenarioCount: 1 });
  });

  it('should read not applicable only when every primary asset carried is rated so', () => {
    const notApplicable = { confidentiality: 'not_applicable' as const, sensitivityLifetimeYears: 5 };
    expect(carriedDataValueOf([notApplicable, notApplicable], 1).confidentiality).toBe('not_applicable');
    expect(carriedDataValueOf([notApplicable, { confidentiality: null, sensitivityLifetimeYears: 5 }], 1).confidentiality).toBeNull();
    expect(carriedDataValueOf([notApplicable, { confidentiality: 'low', sensitivityLifetimeYears: 5 }], 1).confidentiality).toBe('low');
    expect(carriedDataValueOf([], 0).confidentiality).toBeNull();
  });
});
