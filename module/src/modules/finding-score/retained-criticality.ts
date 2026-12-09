import type { AssetCriticality } from '../supporting-assets/constants';
import { ASSET_CRITICALITY_SEVERITY, DECLARED_CRITICALITY_VALUES } from '../supporting-assets/constants';

export const RETAINED_CRITICALITY_SOURCES = ['declared', 'derived'] as const;
export type RetainedCriticalitySource = (typeof RETAINED_CRITICALITY_SOURCES)[number];

/**
 * The criticality a finding is scored with: the highest of the declared one and the rank of the
 * highest derived level, the declared one kept on a tie. A declared `unknown` with no derived level
 * stays `unknown`, for the tenant's setting to price.
 */
export const retainedCriticality = (
  declared: AssetCriticality,
  derivedRank: number | null,
): { criticality: AssetCriticality, source: RetainedCriticalitySource } => {
  const derived = derivedRank === null ? undefined : DECLARED_CRITICALITY_VALUES.find((band) => ASSET_CRITICALITY_SEVERITY[band] === derivedRank);
  return derived !== undefined && ASSET_CRITICALITY_SEVERITY[derived] > ASSET_CRITICALITY_SEVERITY[declared]
    ? { criticality: derived, source: 'derived' }
    : { criticality: declared, source: 'declared' };
};
