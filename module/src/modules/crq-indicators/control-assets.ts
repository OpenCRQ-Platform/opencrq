import type { CheckVerdict } from '../openaev-connector/schema';
import type { FindingListState } from '../supporting-assets/constants';
import type { ControlAssetVerdict } from './control-asset-verdicts';
import type { TestResultValidity } from '../crq-indicator-settings/test-result-validity';
import { decidingChecks } from '../control-points/check-runs';
import { isWithinValidity } from '../crq-indicator-settings/test-result-validity';
import { CONTROL_ASSET_VERDICTS } from './control-asset-verdicts';

export interface ControlAssetScenario {
  id: string,
  name: string,
  organizationId: string,
}

/** A link of the asset to a primary asset of a harvest scenario's data, which nobody gave a role. */
export interface UnqualifiedLink {
  id: string,
  primaryAssetName: string,
}

/** The one action that brings an asset a harvest scenario leaves out into its figure. */
export type ControlAssetToComplete =
  | { action: 'link' }
  | { action: 'role', links: Array<UnqualifiedLink> }
  | { action: 'exposure' };

/**
 * What an asset misses to count in the harvest scenarios: a tested internet-facing asset linked to no
 * data is linked first, then a link with no role is given one, which may make the asset a carrier,
 * and only then does a carrier of the tenant's own with an unknown exposure have it set.
 */
export const controlAssetToComplete = (asset: {
  tested: boolean,
  internetFacing: boolean,
  linkedToData: boolean,
  unqualifiedLinks: ReadonlyArray<UnqualifiedLink>,
  exposureToSet: boolean,
}): ControlAssetToComplete | null => {
  if (asset.tested && asset.internetFacing && !asset.linkedToData) {
    return { action: 'link' };
  }
  if (asset.unqualifiedLinks.length > 0) {
    return { action: 'role', links: [...asset.unqualifiedLinks] };
  }
  return asset.exposureToSet ? { action: 'exposure' } : null;
};

/**
 * What an asset's findings say of a control and its layers: those a measurement rule counts against
 * them, as their Findings tab lists them.
 */
export interface ControlAssetFindings {
  /** The worst finding wins: one fresh failure fails the asset, a result older than the validity expires. */
  result: ControlAssetVerdict,
  /** The latest Last seen among the findings the result is read from, null while untested. */
  lastSeenAt: Date | null,
  /** Of the findings the asset's control filter lists, those applicable and those passed. */
  applicableFindingCount: number,
  passedFindingCount: number,
  /** The sources reporting any of its counted findings. */
  sources: Array<string>,
}

export interface ControlAsset {
  supportingAssetId: string,
  name: string | null,
  derivedName: string | null,
  /** Null where the caller reads only what the assets miss. */
  findings: ControlAssetFindings | null,
  /** The harvest now, decrypt later scenarios whose data the asset carries. */
  scenarios: Array<ControlAssetScenario>,
  /** The OpenAEV endpoint the asset was synchronised from, null when OpenAEV does not know it as one. */
  openaevEndpoint: { assetId: string, openaevTenantId: string } | null,
  /** Null when the asset misses nothing to count in the harvest scenarios the control plays in. */
  toComplete: ControlAssetToComplete | null,
}

interface VerdictReading {
  verdict: CheckVerdict,
  checkedAt: Date,
}

const latestFirst = (one: VerdictReading, other: VerdictReading): number => other.checkedAt.getTime() - one.checkedAt.getTime();

const latestOf = <Test extends VerdictReading>(tests: ReadonlyArray<Test>): Test | undefined => [...tests].sort(latestFirst).at(0);

/**
 * The verdict of one asset across the control's measured readings. A fresh failure on any of them
 * fails it, since one harvestable flow is enough; then a fresh pass; then a pass or failure older
 * than the validity, which has expired; then a reading that reached it without testing it, untested.
 */
export const controlAssetVerdictOf = <Test extends VerdictReading>(
  latest: ReadonlyArray<Test>,
  counted: ReadonlyArray<Test>,
  validity: TestResultValidity,
  now: Date,
): { verdict: ControlAssetVerdict, test: Test | null } => {
  const fresh = counted.filter((test) => isWithinValidity(test.checkedAt, validity, now));
  const failed = latestOf(fresh.filter((test) => test.verdict === 'failed'));
  if (failed !== undefined) {
    return { verdict: 'failed', test: failed };
  }
  const passed = latestOf(fresh);
  if (passed !== undefined) {
    return { verdict: 'passed', test: passed };
  }
  const stale = latestOf(counted);
  if (stale !== undefined) {
    return { verdict: 'expired', test: stale };
  }
  return { verdict: 'untested', test: latestOf(latest) ?? null };
};

/** One finding of an asset a measurement rule counts against a member of the control, applicable or passed, with its Last seen. */
export interface CountedCheck {
  evidenceId: string,
  isExposed: boolean,
  observedAt: Date,
}

/**
 * An asset's findings for a control and its layers. Each member reads its checks as the asset's
 * Protected by tab does (`decidingChecks`), a member whose checks all fell out of the validity
 * listing none of them; an applicable defect no run reports passed always counts. The counts are of
 * those listed findings, by their list state.
 */
export const controlAssetFindingsOf = (
  checksPerMember: ReadonlyArray<ReadonlyArray<CountedCheck>>,
  defectIds: ReadonlyArray<string>,
  listed: ReadonlyMap<string, { listState: FindingListState, sources: ReadonlyArray<string> }>,
  freshSince: Date | null,
): ControlAssetFindings => {
  const fresh = checksPerMember.flatMap((checks) => {
    const deciding = decidingChecks(checks, freshSince);
    return freshSince === null || deciding.some((check) => check.observedAt.getTime() >= freshSince.getTime()) ? deciding : [];
  });
  const all = checksPerMember.flat();
  const ids = new Set([...fresh.map((check) => check.evidenceId), ...defectIds]);
  const inState = (state: FindingListState) => [...ids].filter((id) => listed.get(id)?.listState === state).length;
  const latest = (checks: ReadonlyArray<CountedCheck>) => (checks.length === 0 ? null : new Date(Math.max(...checks.map((check) => check.observedAt.getTime()))));
  const result: ControlAssetVerdict = fresh.length > 0 || defectIds.length > 0
    ? (defectIds.length > 0 || fresh.some((check) => check.isExposed) ? 'failed' : 'passed')
    : (all.length > 0 ? 'expired' : 'untested');
  return {
    result,
    lastSeenAt: result === 'expired' ? latest(all) : latest(fresh),
    applicableFindingCount: inState('applicable'),
    passedFindingCount: inState('passed'),
    sources: [...new Set([...all.map((check) => check.evidenceId), ...defectIds].flatMap((id) => listed.get(id)?.sources ?? []))].sort(),
  };
};

export interface ControlAssets {
  /** False for a control no injector reads, through itself or a layer. */
  measured: boolean,
  measuredValidityDays: number | null,
  assets: Array<ControlAsset>,
}

const VERDICT_ORDER = new Map(CONTROL_ASSET_VERDICTS.map((verdict, index) => [verdict, index]));

const resultRank = (asset: ControlAsset): number => VERDICT_ORDER.get(asset.findings?.result ?? 'untested') ?? 0;

/** Failing assets first, then expired, untested and passing ones, each by name. */
export const compareControlAssets = (one: ControlAsset, other: ControlAsset): number =>
  resultRank(one) - resultRank(other)
  || (one.name ?? one.derivedName ?? '').localeCompare(other.name ?? other.derivedName ?? '')
  || one.supportingAssetId.localeCompare(other.supportingAssetId);
