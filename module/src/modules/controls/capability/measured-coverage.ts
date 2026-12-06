import type { OpenaevCheckName } from '../../openaev-connector/schema';
import type { CoverageBucket, StrengthRung } from './constants';
import { coverageCoefficient } from './constants';

/** What the injector contract of a `tls-pqc` inject names as its injector. */
export const TLS_PQC_INJECTOR_TYPE = 'openaev_tls_pqc';

/**
 * The controls and layers an OpenAEV injector can read, by catalogue id, with the injector and the
 * check that decides whether one asset is protected: the only targets a control point can measure.
 * Which OpenAEV scenario measures one is its attachments' to say. Every other control keeps a
 * declared coverage, which a test can lower and never raise (`tested-efficacy.ts`).
 */
export const MEASURED_CONTROLS: ReadonlyArray<{ readonly capabilityExternalId: string, readonly checkName: OpenaevCheckName, readonly injectorType: string }> = [
  { capabilityExternalId: 'DIT-PQC', checkName: 'tls-pqc', injectorType: TLS_PQC_INJECTOR_TYPE },
];

export const measuredCheckOf = (capabilityExternalId: string): OpenaevCheckName | null =>
  MEASURED_CONTROLS.find((control) => control.capabilityExternalId === capabilityExternalId)?.checkName ?? null;

/** What a reading of verdicts counts for: the control or layer, and the check its injector runs. */
export interface MeasuredReading {
  readonly capabilityExternalId: string,
  readonly checkName: OpenaevCheckName,
}

/** A data carrier's latest verdict a check reached it with, null while none did. */
export type MeasuredAssetVerdict = 'passed' | 'failed' | null;

/** A data carrier's latest verdict, with the third parties whose endpoint it is, none for the tenant's own asset. */
export interface MeasuredAsset {
  readonly verdict: MeasuredAssetVerdict,
  readonly thirdPartyIds: ReadonlyArray<string>,
}

export interface ThirdPartyFailures {
  readonly thirdPartyId: string,
  readonly failed: number,
}

/** The assets a measured control should protect for one scenario, by what their latest verdict says. */
export interface MeasuredAssetCounts {
  readonly assets: number,
  readonly passed: number,
  readonly failed: number,
  /** Of `failed`, the assets that are a third party's endpoint, the third party's to fix; absent when none is. */
  readonly failedEndpoints?: number,
  /** The failing endpoints per third party, by third party id: an endpoint of two third parties counts for each. */
  readonly failedByThirdParty?: ReadonlyArray<ThirdPartyFailures>,
}

export const countMeasuredAssets = (verdicts: ReadonlyArray<MeasuredAssetVerdict>): MeasuredAssetCounts => ({
  assets: verdicts.length,
  passed: verdicts.filter((verdict) => verdict === 'passed').length,
  failed: verdicts.filter((verdict) => verdict === 'failed').length,
});

export const countMeasuredCarriers = (carriers: ReadonlyArray<MeasuredAsset>): MeasuredAssetCounts => {
  const counts = countMeasuredAssets(carriers.map((carrier) => carrier.verdict));
  const failingEndpoints = carriers.filter((carrier) => carrier.verdict === 'failed' && carrier.thirdPartyIds.length > 0);
  if (failingEndpoints.length === 0) {
    return counts;
  }
  const byThirdParty = new Map<string, number>();
  for (const thirdPartyId of failingEndpoints.flatMap((carrier) => [...new Set(carrier.thirdPartyIds)])) {
    byThirdParty.set(thirdPartyId, (byThirdParty.get(thirdPartyId) ?? 0) + 1);
  }
  return {
    ...counts,
    failedEndpoints: failingEndpoints.length,
    failedByThirdParty: [...byThirdParty].sort(([one], [other]) => (one < other ? -1 : Number(one > other))).map(([thirdPartyId, failed]) => ({ thirdPartyId, failed })),
  };
};

export const untestedAssets = (counts: MeasuredAssetCounts): number => counts.assets - counts.passed - counts.failed;

/** The failing assets that are the tenant's own to fix, a third party's endpoints left out. */
export const ownFailingAssets = (counts: MeasuredAssetCounts): number => counts.failed - (counts.failedEndpoints ?? 0);

/** The same assets with `fixed` of the failing ones passing, the untested ones held, which a fix lever prices. */
export const withFailingFixed = (counts: MeasuredAssetCounts, fixed: number): MeasuredAssetCounts =>
  ({ assets: counts.assets, passed: counts.passed + fixed, failed: counts.failed - fixed });

/**
 * A passing asset counts as protected and a failing one as not, whatever is declared, and an untested one
 * counts at the declared bucket's coefficient, at most `cap` (a layer's control's coverage,
 * `layerCoverageCap`). With no asset to protect the control is absent.
 */
export const measuredCoverage = (counts: MeasuredAssetCounts, bucket: CoverageBucket, cap = 1): number =>
  (counts.assets === 0 ? 0 : (counts.passed + Math.min(coverageCoefficient(bucket), cap) * untestedAssets(counts)) / counts.assets);

/** A passing check proves the lowest rung above absent, so a control declared absent reads that rung once one asset passes. */
export const measuredStrengthRung = (counts: MeasuredAssetCounts, declared: StrengthRung): StrengthRung =>
  (declared === 'L0' && counts.passed > 0 ? 'L1' : declared);
