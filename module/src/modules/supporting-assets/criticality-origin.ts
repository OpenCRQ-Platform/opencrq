import type { AssetCriticality } from './constants';

export interface CriticalityLiftOrigin {
  id: string,
  name: string | null,
  derivedName: string | null,
}

/**
 * Where a declared criticality comes from, as `resolveAssetAttributes` picks it: a value saved by
 * hand, else the most severe of the connectors' readings and the identity lift, a connector named
 * first on a tie.
 */
export type DeclaredCriticalityOrigin =
  | { kind: 'manual' }
  | { kind: 'connector', sources: Array<string> }
  | { kind: 'identity', identity: CriticalityLiftOrigin | null }
  | { kind: 'unknown' };

export const declaredCriticalityOrigin = (
  declared: AssetCriticality,
  inputs: {
    manual: AssetCriticality | null,
    reports: ReadonlyArray<{ source: string | null, reportedCriticality: AssetCriticality }>,
    lift: { criticality: AssetCriticality, identity: CriticalityLiftOrigin | null } | null,
  },
): DeclaredCriticalityOrigin => {
  if (declared === 'unknown') {
    return { kind: 'unknown' };
  }
  if (inputs.manual !== null) {
    return { kind: 'manual' };
  }
  const sources = [...new Set(inputs.reports.flatMap((report) => (report.reportedCriticality === declared && report.source !== null ? [report.source] : [])))];
  if (sources.length > 0) {
    return { kind: 'connector', sources };
  }
  if (inputs.lift?.criticality === declared) {
    return { kind: 'identity', identity: inputs.lift.identity };
  }
  return { kind: 'unknown' };
};
