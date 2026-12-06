import type { AssetCategory, MisconfigurationCheck, MisconfigurationKind } from '../supporting-assets/constants';
import type { CheckVerdict, CheckVerdictSource } from '../openaev-connector/schema';
import type { MisconfigurationRuleTarget } from '../control-points/misconfiguration-rules';
import type { ControlAssetVerdict } from './control-asset-verdicts';
import type { TestResultValidity } from '../crq-indicator-settings/test-result-validity';
import { isWithinValidity } from '../crq-indicator-settings/test-result-validity';
import { CONTROL_ASSET_VERDICTS } from './control-asset-verdicts';
import { protectedFamilies } from './misconfigured-controls';

/** One test of an asset, with the control point its OpenAEV scenario is, none for a one-off test. */
export interface ControlAssetTest {
  verdict: CheckVerdict,
  source: CheckVerdictSource,
  checkedAt: Date,
  injectId: string,
  simulationId: string | null,
  /** Null for a one-off test, an atomic testing. */
  openaevScenarioId: string | null,
  openaevAssetId: string,
  openaevTenantId: string | null,
  openaevAssetIsEndpoint: boolean,
  injectGone: boolean,
  controlPoint: { id: string, name: string } | null,
}

export interface ControlAssetMisconfiguration {
  check: MisconfigurationCheck,
  kind: MisconfigurationKind,
  port: number | null,
  /** The control or layer a rule counts it against. */
  capabilityExternalId: string,
}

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

export interface ControlAsset {
  supportingAssetId: string,
  name: string | null,
  derivedName: string | null,
  verdict: ControlAssetVerdict,
  /** The test behind the verdict, null while none reached the asset. */
  test: ControlAssetTest | null,
  misconfigurations: Array<ControlAssetMisconfiguration>,
  /** The harvest now, decrypt later scenarios whose data the asset carries. */
  scenarios: Array<ControlAssetScenario>,
  /** The OpenAEV endpoint the asset was synchronised from, null when OpenAEV does not know it as one. */
  openaevEndpoint: { assetId: string, openaevTenantId: string } | null,
  /** Null when the asset misses nothing to count in the harvest scenarios the control plays in. */
  toComplete: ControlAssetToComplete | null,
}

type VerdictReading = Pick<ControlAssetTest, 'verdict' | 'checkedAt'>;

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

/**
 * The misconfigurations a rule counts against one of `capabilityExternalIds`, on an asset of a family
 * that control or layer protects: the run never applies it to any other.
 */
export const misconfigurationsCountedAgainst = (
  misconfigurations: ReadonlyArray<{ check: MisconfigurationCheck, kind: MisconfigurationKind, port: number | null }>,
  category: AssetCategory | undefined,
  rules: ReadonlyArray<MisconfigurationRuleTarget>,
  capabilityExternalIds: ReadonlyArray<string>,
): Array<ControlAssetMisconfiguration> => misconfigurations.flatMap(({ check, kind, port }) => {
  const target = rules.find((rule) => rule.check === check && rule.kind === kind
    && capabilityExternalIds.includes(rule.capabilityExternalId)
    && category !== undefined && protectedFamilies(rule.capabilityExternalId).includes(category));
  return target === undefined ? [] : [{ check, kind, port, capabilityExternalId: target.capabilityExternalId }];
});

export interface ControlAssets {
  /** False for a control no injector reads, through itself or a layer. */
  measured: boolean,
  measuredValidityDays: number | null,
  assets: Array<ControlAsset>,
}

const VERDICT_ORDER = new Map(CONTROL_ASSET_VERDICTS.map((verdict, index) => [verdict, index]));

/** Failing assets first, then expired, untested and passing ones, each by name. */
export const compareControlAssets = (one: ControlAsset, other: ControlAsset): number =>
  (VERDICT_ORDER.get(one.verdict) ?? 0) - (VERDICT_ORDER.get(other.verdict) ?? 0)
  || (one.name ?? one.derivedName ?? '').localeCompare(other.name ?? other.derivedName ?? '')
  || one.supportingAssetId.localeCompare(other.supportingAssetId);
