import type { SecurityNeedLevel } from '../primary-assets/constants';
import type { FixAssetGain } from './failing-fix-lever';
import { SECURITY_NEED_LEVELS } from '../primary-assets/constants';
import { failingFixAmount } from './failing-fix-lever';

/** What the data an asset transmits or stores is worth keeping secret, which orders two equal fix shares. */
export interface CarriedDataValue {
  /** The highest confidentiality need of the primary assets it carries, null when none declares one. */
  confidentiality: SecurityNeedLevel | null,
  /** The longest sensitivity lifetime of those primary assets, null when one stays sensitive forever. */
  sensitivityLifetimeYears: number | null,
  /** The harvest now, decrypt later scenarios whose data it carries. */
  scenarioCount: number,
}

const confidentialityRank = (level: SecurityNeedLevel | null): number => (level === null ? -1 : SECURITY_NEED_LEVELS.indexOf(level));

/**
 * The value of the data one asset carries, from the primary assets it transmits or stores. A primary
 * asset with no lifetime stays sensitive forever, so it outlasts any lifetime.
 */
export const carriedDataValueOf = (
  primaryAssets: ReadonlyArray<{ confidentiality: SecurityNeedLevel | null, sensitivityLifetimeYears: number | null }>,
  scenarioCount: number,
): CarriedDataValue => ({
  confidentiality: primaryAssets.reduce<SecurityNeedLevel | null>(
    (highest, row) => (confidentialityRank(row.confidentiality) > confidentialityRank(highest) ? row.confidentiality : highest),
    null,
  ),
  sensitivityLifetimeYears: primaryAssets.length === 0 || primaryAssets.some((row) => row.sensitivityLifetimeYears === null)
    ? null
    : Math.max(...primaryAssets.map((row) => row.sensitivityLifetimeYears ?? 0)),
  scenarioCount,
});

const lifetimeRank = (years: number | null): number => (years === null ? Number.POSITIVE_INFINITY : years);

export interface RankedMisconfiguration {
  id: string,
  name: string | null,
  derivedName: string | null,
  kind: string,
  port: number | null,
  gain: FixAssetGain,
  dataValue: CarriedDataValue,
}

/**
 * A misconfiguration that moves no figure last (on an asset that passes the check, or of a kind no
 * rule counts), before it one counting against a control no check measures, which has no share to
 * price; the largest "fix this asset" gain first, an unpriced one counting as 0. Every failing asset
 * has the same share, so the value of the data the asset carries breaks the tie: confidentiality
 * need, then sensitivity lifetime, then the scenarios it counts in. Then by asset, defect and port,
 * the id breaking the last tie so the list never reorders between two reads.
 */
const passesRank = (gain: FixAssetGain): number => {
  switch (gain.state) {
    case 'asset-passes':
    case 'no-rule':
      return 2;
    case 'not-measured':
      return 1;
    case 'amount':
    case 'zero':
    case 'none-failing':
    case 'no-ale':
    case 'not-computed':
      return 0;
  }
};

export const comparePriorityMisconfigurations = (one: RankedMisconfiguration, other: RankedMisconfiguration): number =>
  passesRank(one.gain) - passesRank(other.gain)
  || failingFixAmount(other.gain) - failingFixAmount(one.gain)
  || confidentialityRank(other.dataValue.confidentiality) - confidentialityRank(one.dataValue.confidentiality)
  || Math.sign(lifetimeRank(other.dataValue.sensitivityLifetimeYears) - lifetimeRank(one.dataValue.sensitivityLifetimeYears))
  || other.dataValue.scenarioCount - one.dataValue.scenarioCount
  || (one.name ?? one.derivedName ?? '').localeCompare(other.name ?? other.derivedName ?? '')
  || one.kind.localeCompare(other.kind)
  || (one.port ?? -1) - (other.port ?? -1)
  || one.id.localeCompare(other.id);
