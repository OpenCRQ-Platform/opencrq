import type { OpenaevCheckName } from '../../openaev-connector/schema';
import type { CoverageBucket, StrengthRung } from './constants';
import { isWithinValidity } from '../../crq-indicator-settings/test-result-validity';
import { coverageCoefficient } from './constants';

/** What the injector contract of a `tls-pqc` inject names as its injector. */
export const TLS_PQC_INJECTOR_TYPE = 'openaev_tls_pqc';

/**
 * The share of an asset a passing `tls-pqc` check speaks for: it negotiates with the asset's TLS
 * services and never sees its SSH or IKE flows, which may still be harvested.
 */
export const TLS_PQC_REACH = 0.8;

export interface MeasuredInjector {
  readonly capabilityExternalId: string,
  readonly checkName: OpenaevCheckName,
  readonly injectorType: string,
  readonly reach: number,
}

/**
 * The controls and layers an OpenAEV injector can read, by catalogue id, with the injector and the
 * check that decides whether one asset is protected: the only targets a control point can measure.
 * Which OpenAEV scenario measures one is its attachments' to say. Every other control keeps a
 * declared coverage, which a test can lower and never raise (`tested-efficacy.ts`).
 */
export const MEASURED_CONTROLS: ReadonlyArray<MeasuredInjector> = [
  { capabilityExternalId: 'DIT-PQC', checkName: 'tls-pqc', injectorType: TLS_PQC_INJECTOR_TYPE, reach: TLS_PQC_REACH },
];

export const measuredCheckOf = (capabilityExternalId: string): OpenaevCheckName | null =>
  MEASURED_CONTROLS.find((control) => control.capabilityExternalId === capabilityExternalId)?.checkName ?? null;

export const measuredInjectorsOf = (capabilityExternalId: string): ReadonlyArray<MeasuredInjector> =>
  MEASURED_CONTROLS.filter((control) => control.capabilityExternalId === capabilityExternalId);

/** What a pass proves on a control the non-empty `injectors` read: the largest of their reaches. */
export const largestReach = (injectors: ReadonlyArray<MeasuredInjector>): number =>
  Math.max(...injectors.map((injector) => injector.reach));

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
  /** For a passing asset, the share of it the passing injector proves. */
  readonly reach?: number,
}

/** A data carrier as one injector's check last read it. */
export interface InjectorCarrier {
  readonly supportingAssetId: string,
  readonly verdict: MeasuredAssetVerdict,
  readonly checkedAt: Date | null,
  readonly thirdPartyIds: ReadonlyArray<string>,
}

/**
 * Whether a verdict still counts at `now`: within the tenant's validity of a test result, the rule
 * OpenAEV expectations follow (`isFreshMeasurement`). Null days never expire one.
 */
export const isFreshVerdict = (checkedAt: Date | null, validityDays: number | null, now: Date): boolean =>
  (checkedAt === null ? validityDays === null : isWithinValidity(checkedAt, { measuredValidityDays: validityDays }, now));

/**
 * One verdict per data carrier across the injectors reading a control, from the latest verdict of
 * each: a stale one reads as untested, one failure fails the asset since one harvestable flow is
 * enough, and otherwise a pass proves the largest reach among the injectors that passed. The
 * carriers are those of the first reading, which every reading of one scenario shares.
 */
export const carriersAcrossInjectors = (
  readings: ReadonlyArray<{ readonly reach: number, readonly carriers: ReadonlyArray<InjectorCarrier> }>,
  isFresh: (checkedAt: Date | null) => boolean,
): Array<MeasuredAsset & { readonly supportingAssetId: string }> => {
  const [first] = readings;
  if (first === undefined) {
    return [];
  }
  const verdictsByAsset = Map.groupBy(
    readings.flatMap(({ reach, carriers }) => carriers
      .filter((carrier) => carrier.verdict !== null && isFresh(carrier.checkedAt))
      .map((carrier) => ({ supportingAssetId: carrier.supportingAssetId, verdict: carrier.verdict, reach }))),
    (row) => row.supportingAssetId,
  );
  return first.carriers.map(({ supportingAssetId, thirdPartyIds }) => {
    const verdicts = verdictsByAsset.get(supportingAssetId) ?? [];
    if (verdicts.some((row) => row.verdict === 'failed')) {
      return { supportingAssetId, thirdPartyIds, verdict: 'failed' as const };
    }
    return verdicts.length === 0
      ? { supportingAssetId, thirdPartyIds, verdict: null }
      : { supportingAssetId, thirdPartyIds, verdict: 'passed' as const, reach: Math.max(...verdicts.map((row) => row.reach)) };
  });
};

export interface ThirdPartyFailures {
  readonly thirdPartyId: string,
  readonly failed: number,
}

/** The assets a measured control should protect for one scenario, by what their latest verdict says. */
export interface MeasuredAssetCounts {
  readonly assets: number,
  readonly passed: number,
  readonly failed: number,
  /** The share of a passing asset its test proves, averaged over the passing assets, the rest of it counting at the declared coverage. */
  readonly reach: number,
  /** Of `failed`, the assets that are a third party's endpoint, the third party's to fix; absent when none is. */
  readonly failedEndpoints?: number,
  /** The failing endpoints per third party, by third party id: an endpoint of two third parties counts for each. */
  readonly failedByThirdParty?: ReadonlyArray<ThirdPartyFailures>,
}

export const countMeasuredAssets = (verdicts: ReadonlyArray<MeasuredAssetVerdict>, reach: number): MeasuredAssetCounts => ({
  assets: verdicts.length,
  passed: verdicts.filter((verdict) => verdict === 'passed').length,
  failed: verdicts.filter((verdict) => verdict === 'failed').length,
  reach,
});

/** `reach` is what a pass proves when no carrier says otherwise, and what a fixed asset will prove. */
export const countMeasuredCarriers = (carriers: ReadonlyArray<MeasuredAsset>, reach: number): MeasuredAssetCounts => {
  const passing = carriers.filter((carrier) => carrier.verdict === 'passed');
  const counts = {
    ...countMeasuredAssets(carriers.map((carrier) => carrier.verdict), reach),
    ...(passing.length === 0 ? {} : { reach: passing.reduce((sum, carrier) => sum + (carrier.reach ?? reach), 0) / passing.length }),
  };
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

type VerdictCounts = Pick<MeasuredAssetCounts, 'assets' | 'passed' | 'failed'>;

export const untestedAssets = (counts: VerdictCounts): number => counts.assets - counts.passed - counts.failed;

/** Whether a test reached one of the assets: with none, the control reads its declaration alone, drawn nowhere. */
export const isTested = (counts: VerdictCounts): boolean => counts.passed + counts.failed > 0;

/** The failing assets that are the tenant's own to fix, a third party's endpoints left out. */
export const ownFailingAssets = (counts: MeasuredAssetCounts): number => counts.failed - (counts.failedEndpoints ?? 0);

/** The same assets with `fixed` of the failing ones passing, the untested ones held, which a fix lever prices. */
export const withFailingFixed = (counts: MeasuredAssetCounts, fixed: number): MeasuredAssetCounts =>
  ({ assets: counts.assets, passed: counts.passed + fixed, failed: counts.failed - fixed, reach: counts.reach });

/** The declared part of an asset's coverage: the bucket's coefficient, at most `cap` (a layer's control's coverage, `layerCoverageCap`). */
export const measuredDeclaredShare = (bucket: CoverageBucket, cap = 1): number => Math.min(coverageCoefficient(bucket), cap);

/**
 * The mean of the per-asset scores: a pass proves its reach and leaves the rest of the asset at the
 * declared share, a failure is 0 whatever is declared, and an untested asset is the declared share.
 * With no asset to protect the control is absent.
 */
export const measuredCoverage = (counts: MeasuredAssetCounts, bucket: CoverageBucket, cap = 1): number => {
  const declared = measuredDeclaredShare(bucket, cap);
  return counts.assets === 0
    ? 0
    : (counts.passed * (counts.reach + (1 - counts.reach) * declared) + declared * untestedAssets(counts)) / counts.assets;
};

/**
 * The coverage of one world, where the unproven share is drawn rather than averaged:
 * `protectedUntested` of the untested assets are protected in full, and `protectedBeyondReach` of the
 * passing ones beyond what their test saw. Its mean over the worlds is `measuredCoverage`.
 */
export const measuredCoverageOfWorld = (counts: MeasuredAssetCounts, protectedUntested: number, protectedBeyondReach: number): number =>
  (counts.assets === 0
    ? 0
    : (counts.passed * counts.reach + (1 - counts.reach) * protectedBeyondReach + protectedUntested) / counts.assets);

/**
 * The masses of `Binomial(trials, probability)` at `0 .. trials`, built outward from the mode and
 * normalised there: started at `k = 0`, `(1 - p)^n` underflows to 0 on a few hundred trials.
 */
const binomialMasses = (trials: number, probability: number): Array<number> => {
  if (probability <= 0 || probability >= 1) {
    return Array.from({ length: trials + 1 }, (_, k) => Number(k === (probability <= 0 ? 0 : trials)));
  }
  const masses = new Array<number>(trials + 1).fill(0);
  const mode = Math.min(trials, Math.floor((trials + 1) * probability));
  const odds = probability / (1 - probability);
  masses[mode] = 1;
  for (let k = mode; k < trials; k += 1) {
    masses[k + 1] = masses[k] * ((trials - k) / (k + 1)) * odds;
  }
  for (let k = mode; k > 0; k -= 1) {
    masses[k - 1] = masses[k] * (k / (trials - k + 1)) / odds;
  }
  const total = masses.reduce((sum, mass) => sum + mass, 0);
  return masses.map((mass) => mass / total);
};

/**
 * The p10 and p90 of the coverage `measuredCoverageOfWorld` draws over the worlds, read off its
 * exact distribution: the untested assets and the unproven share of the passing ones each protected
 * at the declared share, independently. With no test reaching an asset nothing is drawn, and both
 * are the mean.
 */
export const measuredCoverageRange = (counts: MeasuredAssetCounts, bucket: CoverageBucket, cap = 1): { p10: number, p90: number } => {
  if (!isTested(counts)) {
    const mean = measuredCoverage(counts, bucket, cap);
    return { p10: mean, p90: mean };
  }
  const declared = measuredDeclaredShare(bucket, cap);
  const untested = binomialMasses(untestedAssets(counts), declared);
  const beyondReach = binomialMasses(counts.passed, declared);
  const outcomes = untested
    .flatMap((untestedMass, protectedUntested) => beyondReach.map((beyondMass, protectedBeyondReach) => ({
      coverage: measuredCoverageOfWorld(counts, protectedUntested, protectedBeyondReach),
      mass: untestedMass * beyondMass,
    })))
    .sort((one, other) => one.coverage - other.coverage);
  const quantile = (level: number): number => {
    let running = 0;
    for (const outcome of outcomes) {
      running += outcome.mass;
      if (running >= level) {
        return outcome.coverage;
      }
    }
    return outcomes[outcomes.length - 1].coverage;
  };
  return { p10: quantile(0.1), p90: quantile(0.9) };
};

/** A passing check proves the lowest rung above absent, so a control declared absent reads that rung once one asset passes. */
export const measuredStrengthRung = (counts: VerdictCounts, declared: StrengthRung): StrengthRung =>
  (declared === 'L0' && counts.passed > 0 ? 'L1' : declared);
