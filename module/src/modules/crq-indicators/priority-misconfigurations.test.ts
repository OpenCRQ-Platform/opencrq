import { describe, expect, it } from 'vitest';
import type { RankedMisconfiguration } from './priority-misconfigurations';
import { comparePriorityMisconfigurations } from './priority-misconfigurations';

const finding = (id: string, values: Partial<RankedMisconfiguration> = {}): RankedMisconfiguration => ({
  id,
  name: 'portal',
  derivedName: null,
  kind: 'no_hybrid_key_exchange',
  port: 443,
  gain: { state: 'not-computed' },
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

  it('should order equal gains by asset, its derived name standing in, then defect, port and id', () => {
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
