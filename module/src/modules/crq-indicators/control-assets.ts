import type { AssetCategory, FindingListState } from '../supporting-assets/constants';
import type { ControlAssetVerdict } from './control-asset-verdicts';
import { allExpired, decidingChecks } from '../control-points/check-runs';
import { CONTROL_ASSET_VERDICTS } from './control-asset-verdicts';
import { protectedFamilies } from './misconfigured-controls';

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
 * What an asset's findings say of a control and its layers: those the mapping decides them by, as
 * their Findings tab lists them.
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
  /** False for an asset whose findings the mapping decides the control by sit on a family it does not protect: they count for nothing. */
  counts: boolean,
  /** The harvest now, decrypt later scenarios whose data the asset carries. */
  scenarios: Array<ControlAssetScenario>,
  /** The OpenAEV endpoint the asset was synchronised from, null when OpenAEV does not know it as one. */
  openaevEndpoint: { assetId: string, openaevTenantId: string } | null,
  /** Null when the asset misses nothing to count in the harvest scenarios the control plays in. */
  toComplete: ControlAssetToComplete | null,
}

/** An asset's verdict for a measured control from its findings' result: past the validity it has expired, with none it is untested. */
export const controlAssetVerdictOf = (reading: { verdict: 'passed' | 'failed', expired: boolean } | undefined): ControlAssetVerdict => {
  if (reading === undefined) {
    return 'untested';
  }
  return reading.expired ? 'expired' : reading.verdict;
};

/** One open observation of a finding the mapping decides a member of the control by, applicable or passed, with its Last seen. */
export interface CountedCheck {
  evidenceId: string,
  isExposed: boolean,
  observedAt: Date,
  /** An expectation's result ages against the validity; a defect stands while its observation is open. */
  ages: boolean,
}

/**
 * An asset's findings for a control and its layers. Each member reads its observations as the
 * asset's Protected by tab does (`decidingChecks`), a member whose observations all fell out of the
 * validity listing none of them. The counts are of those listed findings, by their list state.
 */
export const controlAssetFindingsOf = (
  checksPerMember: ReadonlyArray<ReadonlyArray<CountedCheck>>,
  listed: ReadonlyMap<string, { listState: FindingListState, sources: ReadonlyArray<string> }>,
  freshSince: Date | null,
): ControlAssetFindings => {
  const fresh = checksPerMember.flatMap((checks) => (allExpired(checks, freshSince) ? [] : decidingChecks(checks, freshSince)));
  const all = checksPerMember.flat();
  const ids = new Set(fresh.map((check) => check.evidenceId));
  const inState = (state: FindingListState) => [...ids].filter((id) => listed.get(id)?.listState === state).length;
  const latest = (checks: ReadonlyArray<CountedCheck>) => (checks.length === 0 ? null : new Date(Math.max(...checks.map((check) => check.observedAt.getTime()))));
  const result: ControlAssetVerdict = fresh.length > 0
    ? (fresh.some((check) => check.isExposed) ? 'failed' : 'passed')
    : (all.length > 0 ? 'expired' : 'untested');
  return {
    result,
    lastSeenAt: result === 'expired' ? latest(all) : latest(fresh),
    applicableFindingCount: inState('applicable'),
    passedFindingCount: inState('passed'),
    sources: [...new Set(all.map((check) => check.evidenceId).flatMap((id) => listed.get(id)?.sources ?? []))].sort(),
  };
};

export interface ControlAssets {
  /** False for a control no injector reads, through itself or a layer. */
  measured: boolean,
  measuredValidityDays: number | null,
  /** The estate's assets of the families the control and its layers protect. */
  protectedCount: number,
  /** Of those, the assets a counted finding fails. */
  failedCount: number,
  /** Of those, the assets no counted finding reaches. */
  untestedCount: number,
  assets: Array<ControlAsset>,
}

/** An asset of the families a control and its layers protect, with the result its counted findings give. */
export interface ControlProtectedAsset {
  supportingAssetId: string,
  name: string | null,
  derivedName: string | null,
  result: ControlAssetVerdict,
}

const VERDICT_ORDER = new Map(CONTROL_ASSET_VERDICTS.map((verdict, index) => [verdict, index]));

const resultRank = (asset: ControlAsset): number => (asset.counts ? (VERDICT_ORDER.get(asset.findings?.result ?? 'untested') ?? 0) : VERDICT_ORDER.size);

/** Failing assets first, then expired, untested and passing ones, the assets that do not count last, each by name. */
export const compareControlAssets = (one: ControlAsset, other: ControlAsset): number =>
  resultRank(one) - resultRank(other)
  || (one.name ?? one.derivedName ?? '').localeCompare(other.name ?? other.derivedName ?? '')
  || one.supportingAssetId.localeCompare(other.supportingAssetId);

/**
 * The assets of the families the control and its layers protect, each failed or passed from its
 * counted findings, past the validity expired, with none untested: failing ones first.
 */
export const protectedAssetsOf = (
  assets: ReadonlyArray<{ id: string, name: string | null, derivedName: string | null }>,
  findings: ReadonlyMap<string, Pick<ControlAssetFindings, 'result'>>,
): Array<ControlProtectedAsset> => assets
  .map(({ id, name, derivedName }): ControlProtectedAsset => ({ supportingAssetId: id, name, derivedName, result: findings.get(id)?.result ?? 'untested' }))
  .sort((one, other) => (VERDICT_ORDER.get(one.result) ?? 0) - (VERDICT_ORDER.get(other.result) ?? 0)
    || (one.name ?? one.derivedName ?? '').localeCompare(other.name ?? other.derivedName ?? '')
    || one.supportingAssetId.localeCompare(other.supportingAssetId));

/** The families the control and its layers protect between them. */
export const familiesProtectedBy = (memberExternalIds: ReadonlyArray<string>): Array<AssetCategory> =>
  [...new Set(memberExternalIds.flatMap((externalId) => protectedFamilies(externalId)))];

/** How many of the estate's assets a control and its layers protect: those of the families they protect between them. */
export const protectedAssetCount = (
  estate: ReadonlyArray<{ categoryId: AssetCategory, assets: number }>,
  memberExternalIds: ReadonlyArray<string>,
): number => {
  const families = new Set(familiesProtectedBy(memberExternalIds));
  return estate.reduce((sum, row) => sum + (families.has(row.categoryId) ? Number(row.assets) : 0), 0);
};
