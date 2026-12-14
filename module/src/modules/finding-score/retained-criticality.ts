import type { AssetCriticality, DeclaredCriticality } from '../supporting-assets/constants';
import { ASSET_CRITICALITY_SEVERITY, DECLARED_CRITICALITY_VALUES } from '../supporting-assets/constants';

export const RETAINED_CRITICALITY_SOURCES = ['declared', 'derived'] as const;
export type RetainedCriticalitySource = (typeof RETAINED_CRITICALITY_SOURCES)[number];

/** A derived rank read back as its level, null for no rank. */
export const derivedCriticalityOfRank = (derivedRank: number | null): DeclaredCriticality | null =>
  (derivedRank === null ? null : DECLARED_CRITICALITY_VALUES.find((band) => ASSET_CRITICALITY_SEVERITY[band] === derivedRank) ?? null);

/**
 * The criticality a finding is scored with and an asset reads as: the highest of the declared one
 * and the derived level, the declared one kept on a tie. A declared `unknown` with no derived level
 * stays `unknown`, for the tenant's setting to price. `retainedCriticalityRank` spells it in SQL.
 */
export const retainedCriticalityOfLevel = (
  declared: AssetCriticality,
  derivedLevel: DeclaredCriticality | null,
): { criticality: AssetCriticality, source: RetainedCriticalitySource } =>
  (derivedLevel !== null && ASSET_CRITICALITY_SEVERITY[derivedLevel] > ASSET_CRITICALITY_SEVERITY[declared]
    ? { criticality: derivedLevel, source: 'derived' }
    : { criticality: declared, source: 'declared' });

/** `retainedCriticalityOfLevel` for the rank of the highest derived level, as the scoring read joins it. */
export const retainedCriticality = (
  declared: AssetCriticality,
  derivedRank: number | null,
): { criticality: AssetCriticality, source: RetainedCriticalitySource } =>
  retainedCriticalityOfLevel(declared, derivedCriticalityOfRank(derivedRank));
