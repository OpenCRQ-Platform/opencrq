import { describe, expect, it } from 'vitest';
import type { CountedFinding } from './check-runs';
import { allExpired, assetFindingVerdictsOf, decidingChecks, oneObservationPerFinding } from './check-runs';

const day = (date: number): Date => new Date(Date.UTC(2026, 11, date));

const finding = (evidenceId: string, supportingAssetId: string, failed: boolean, observedAt: Date, port: number | null = 443): CountedFinding => ({
  evidenceId,
  supportingAssetId,
  name: 'tls-pqc:no_hybrid_key_exchange',
  check: 'tls-pqc',
  kind: 'no_hybrid_key_exchange',
  port,
  failed,
  observedAt,
  ages: true,
});

const defect = (evidenceId: string, supportingAssetId: string, observedAt: Date): CountedFinding => ({
  evidenceId,
  supportingAssetId,
  name: 'Weak cipher suite',
  check: null,
  kind: null,
  port: null,
  failed: true,
  observedAt,
  ages: false,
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
      {
        supportingAssetId: 'a',
        verdict: 'failed',
        checkedAt: day(3),
        expired: false,
        finding: { evidenceId: 'a-9443', name: 'tls-pqc:no_hybrid_key_exchange', check: 'tls-pqc', kind: 'no_hybrid_key_exchange', port: 9443 },
      },
      {
        supportingAssetId: 'b',
        verdict: 'passed',
        checkedAt: day(2),
        expired: false,
        finding: { evidenceId: 'b-443', name: 'tls-pqc:no_hybrid_key_exchange', check: 'tls-pqc', kind: 'no_hybrid_key_exchange', port: 443 },
      },
    ]);
  });

  it('reads an asset from its findings seen within the validity alone, all of them and expired when none is', () => {
    const verdicts = assetFindingVerdictsOf([
      finding('a-old', 'a', true, day(1)),
      finding('a-new', 'a', false, day(5), 8443),
      finding('b-old', 'b', true, day(1)),
    ], day(4));

    expect(verdicts.map(({ supportingAssetId, verdict, checkedAt, expired }) => ({ supportingAssetId, verdict, checkedAt, expired }))).toEqual([
      { supportingAssetId: 'a', verdict: 'passed', checkedAt: day(5), expired: false },
      { supportingAssetId: 'b', verdict: 'failed', checkedAt: day(1), expired: true },
    ]);
  });

  it('keeps a defect deciding past the validity, named by its definition', () => {
    const [verdict] = assetFindingVerdictsOf([finding('a-old', 'a', false, day(1)), defect('a-defect', 'a', day(2))], day(4));

    expect(verdict).toEqual({
      supportingAssetId: 'a',
      verdict: 'failed',
      checkedAt: day(2),
      expired: false,
      finding: { evidenceId: 'a-defect', name: 'Weak cipher suite', check: null, kind: null, port: null },
    });
  });
});

describe('decidingChecks and allExpired', () => {
  it('ages nothing without a validity', () => {
    const checks = [finding('a', 'a', false, day(1))];

    expect(decidingChecks(checks, null)).toEqual(checks);
    expect(allExpired(checks, null)).toBe(false);
  });

  it('ages each expectation observation on its own', () => {
    const old = finding('old', 'a', true, day(1));
    const recent = finding('recent', 'a', false, day(5));

    expect(decidingChecks([old, recent], day(4))).toEqual([recent]);
    expect(allExpired([old, recent], day(4))).toBe(false);
    expect(allExpired([old], day(4))).toBe(true);
  });
});

describe('oneObservationPerFinding', () => {
  it('keeps one observation of a finding two sources observe, the latest failing one before any later pass', () => {
    const failing = finding('e1', 'a1', true, day(2));
    const kept = oneObservationPerFinding([finding('e1', 'a1', true, day(1)), failing, finding('e1', 'a1', false, day(5)), finding('e2', 'a1', false, day(3)), finding('e2', 'a1', false, day(4))]);
    expect(kept).toEqual([failing, finding('e2', 'a1', false, day(4))]);
  });
});
