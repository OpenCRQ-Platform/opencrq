import { describe, expect, it } from 'vitest';
import type { CountedFinding } from './check-runs';
import { assetFindingVerdictsOf } from './check-runs';

const day = (date: number): Date => new Date(Date.UTC(2026, 11, date));

const finding = (evidenceId: string, supportingAssetId: string, failed: boolean, observedAt: Date, port: number | null = 443): CountedFinding => ({
  evidenceId,
  supportingAssetId,
  check: 'tls-pqc',
  kind: 'no_hybrid_key_exchange',
  port,
  failed,
  observedAt,
});

describe('assetFindingVerdictsOf', () => {
  it('fails an asset one applicable finding fails, on the latest one, and passes it when all passed', () => {
    const verdicts = assetFindingVerdictsOf([
      finding('a-443', 'a', false, day(3)),
      finding('a-8443', 'a', true, day(1), 8443),
      finding('a-9443', 'a', true, day(2), 9443),
      finding('b-443', 'b', false, day(2)),
    ], null);

    expect(verdicts).toEqual([
      { supportingAssetId: 'a', verdict: 'failed', checkedAt: day(3), finding: { evidenceId: 'a-9443', check: 'tls-pqc', kind: 'no_hybrid_key_exchange', port: 9443 } },
      { supportingAssetId: 'b', verdict: 'passed', checkedAt: day(2), finding: { evidenceId: 'b-443', check: 'tls-pqc', kind: 'no_hybrid_key_exchange', port: 443 } },
    ]);
  });

  it('reads an asset from its findings seen within the validity alone, all of them when none is', () => {
    const verdicts = assetFindingVerdictsOf([
      finding('a-old', 'a', true, day(1)),
      finding('a-new', 'a', false, day(5), 8443),
      finding('b-old', 'b', true, day(1)),
    ], day(4));

    expect(verdicts.map(({ supportingAssetId, verdict, checkedAt }) => ({ supportingAssetId, verdict, checkedAt }))).toEqual([
      { supportingAssetId: 'a', verdict: 'passed', checkedAt: day(5) },
      { supportingAssetId: 'b', verdict: 'failed', checkedAt: day(1) },
    ]);
  });
});
