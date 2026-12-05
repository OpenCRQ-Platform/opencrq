import type { OpenaevCheckName } from '../../openaev-connector/schema';
import type { CoverageBucket, StrengthRung } from './constants';
import { coverageCoefficient } from './constants';

/**
 * The controls whose coverage a scenario measures on its own assets, by catalogue id, with the OpenAEV
 * check that decides whether one asset is protected. Every other control keeps a declared coverage,
 * which a test can lower and never raise (`tested-efficacy.ts`).
 */
export const MEASURED_CONTROLS: ReadonlyArray<{ readonly capabilityExternalId: string, readonly checkName: OpenaevCheckName }> = [
  { capabilityExternalId: 'PQC', checkName: 'tls-pqc' },
];

export const measuredCheckOf = (capabilityExternalId: string): OpenaevCheckName | null =>
  MEASURED_CONTROLS.find((control) => control.capabilityExternalId === capabilityExternalId)?.checkName ?? null;

/** A data carrier's latest verdict a check reached it with, null while none did. */
export type MeasuredAssetVerdict = 'passed' | 'failed' | null;

/** The assets a measured control should protect for one scenario, by what their latest verdict says. */
export interface MeasuredAssetCounts {
  readonly assets: number,
  readonly passed: number,
  readonly failed: number,
}

export const countMeasuredAssets = (verdicts: ReadonlyArray<MeasuredAssetVerdict>): MeasuredAssetCounts => ({
  assets: verdicts.length,
  passed: verdicts.filter((verdict) => verdict === 'passed').length,
  failed: verdicts.filter((verdict) => verdict === 'failed').length,
});

export const untestedAssets = (counts: MeasuredAssetCounts): number => counts.assets - counts.passed - counts.failed;

/** The same assets with every failing one passing, which the control's "fix every failing asset" lever prices. */
export const withFailingFixed = (counts: MeasuredAssetCounts): MeasuredAssetCounts =>
  ({ assets: counts.assets, passed: counts.passed + counts.failed, failed: 0 });

/**
 * A passing asset counts as protected and a failing one as not, whatever is declared, and an untested one
 * counts at the declared bucket's coefficient. With no asset to protect the control is absent.
 */
export const measuredCoverage = (counts: MeasuredAssetCounts, bucket: CoverageBucket): number =>
  (counts.assets === 0 ? 0 : (counts.passed + coverageCoefficient(bucket) * untestedAssets(counts)) / counts.assets);

/** A passing check proves the lowest rung above absent, so a control declared absent reads that rung once one asset passes. */
export const measuredStrengthRung = (counts: MeasuredAssetCounts, declared: StrengthRung): StrengthRung =>
  (declared === 'L0' && counts.passed > 0 ? 'L1' : declared);
