import type { DerivedCriticality } from '../asset-dependencies/derived-criticality';
import type { AssetCriticality } from './constants';
import { retainedCriticalityOfLevel } from '../finding-score/retained-criticality';
import { ASSET_CRITICALITY_SEVERITY } from './constants';

export type DeclaredCriticalityOrigin =
  | { kind: 'manual', setByUserName: string | null, setAt: Date }
  | { kind: 'connector', sources: Array<string> }
  | { kind: 'unknown' };

/** The source a criticality pushed by XTM One reports under: its source rows carry no connector to name one. */
export const XTM_ONE_REPORTING_SOURCE = 'xtm_one';

export const RETAINED_CRITICALITY_ORIGINS = ['declared', 'business_context', 'technical_relations'] as const;
export type RetainedCriticalityOrigin = (typeof RETAINED_CRITICALITY_ORIGINS)[number];

export interface CriticalityLiftIdentity {
  id: string,
  name: string | null,
  derivedName: string | null,
  /** The identity's retained criticality, the one the lift reads. */
  criticality: AssetCriticality,
}

export interface CriticalityDetailsInputs {
  /** `supporting_assets.criticality`: the value saved by hand, else the most severe of the connectors' readings and the lift. */
  stored: AssetCriticality,
  manual: { criticality: AssetCriticality, setByUserName: string | null, setAt: Date } | null,
  reports: ReadonlyArray<{ source: string | null, reportedCriticality: AssetCriticality }>,
  lift: { criticality: AssetCriticality, identity: CriticalityLiftIdentity | null } | null,
  businessContext: DerivedCriticality,
}

export interface CriticalityDetails {
  retained: { criticality: AssetCriticality, origin: RetainedCriticalityOrigin },
  declared: { criticality: AssetCriticality, origin: DeclaredCriticalityOrigin },
  businessContext: DerivedCriticality,
  /** `counted` is false when a value saved by hand overrides the lift. */
  technicalRelations: { criticality: AssetCriticality, identity: CriticalityLiftIdentity | null, counted: boolean } | null,
}

const severity = (criticality: AssetCriticality): number => ASSET_CRITICALITY_SEVERITY[criticality];

/**
 * The three criticalities an asset reads as, set apart: the declared one (by hand or by its
 * connectors), the one its business context derives, and the one its technical relations lift it
 * to; and which of them it retains, the declared one first on a tie, then the business context.
 */
export const criticalityDetailsOf = (inputs: CriticalityDetailsInputs): CriticalityDetails => {
  const declaredCriticality = inputs.manual?.criticality
    ?? inputs.reports.reduce<AssetCriticality>((acc, report) => (severity(report.reportedCriticality) > severity(acc) ? report.reportedCriticality : acc), 'unknown');
  const sources = [...new Set(inputs.reports.flatMap((report) => (report.reportedCriticality === declaredCriticality && report.source !== null ? [report.source] : [])))];
  const declaredOrigin: DeclaredCriticalityOrigin = inputs.manual !== null
    ? { kind: 'manual', setByUserName: inputs.manual.setByUserName, setAt: inputs.manual.setAt }
    : declaredCriticality === 'unknown' || sources.length === 0 ? { kind: 'unknown' } : { kind: 'connector', sources };
  const technicalRelations = inputs.lift === null ? null : { ...inputs.lift, counted: inputs.manual === null };
  const retained = retainedCriticalityOfLevel(inputs.stored, inputs.businessContext.level);
  const origin: RetainedCriticalityOrigin = severity(retained.criticality) <= severity(declaredCriticality)
    ? 'declared'
    : inputs.businessContext.level === retained.criticality || technicalRelations?.counted !== true ? 'business_context' : 'technical_relations';
  return {
    retained: { criticality: retained.criticality, origin },
    declared: { criticality: declaredCriticality, origin: declaredOrigin },
    businessContext: inputs.businessContext,
    technicalRelations,
  };
};
