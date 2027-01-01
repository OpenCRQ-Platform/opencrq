import type { EvidenceFamily, SyncFindingType, SyncRuleSet } from '@app/module';
import { SYNC_FINDING_TYPES } from '@app/module';

const LEFT_OUT_REASON = 'Left out by the synchronization rules of the OpenAEV connector';

/** The evidence each type of finding is written as. */
const FAMILY_OF_TYPE = {
  cve: 'cve',
  weakness: 'openaev-weakness',
  tls_pqc_check: 'tls-pqc',
  security_result: 'technique',
} as const satisfies Record<SyncFindingType, EvidenceFamily>;

/** The service methods the rules call, as plain functions so a test can hand them over as `vi.fn()`. */
export interface SyncRulesServices {
  supportingAssets: {
    leaveOutConnectorEvidence: (params: {
      connectorId: string,
      family: EvidenceFamily,
      sourceFindingIds?: ReadonlyArray<string>,
      reason: string,
    }) => Promise<number>,
    takeBackConnectorEvidence: (params: { connectorId: string, family: EvidenceFamily }) => Promise<void>,
  },
}

/** What a run read, wrote and left out of one type of finding. */
export interface FindingTypeCounts {
  read: number,
  written: number,
  skipped: number,
  leftOut: number,
}

export type CountsByType = Record<SyncFindingType, FindingTypeCounts>;

const noCounts = (): FindingTypeCounts => ({ read: 0, written: 0, skipped: 0, leftOut: 0 });

export const emptyCountsByType = (): CountsByType =>
  ({ cve: noCounts(), weakness: noCounts(), tls_pqc_check: noCounts(), security_result: noCounts() });

/** Withdraws everything the connector holds of the types a rule switches off. Returns the number of findings closed. */
export const leaveOutDisabledTypes = async (svc: SyncRulesServices, connectorId: string, rules: SyncRuleSet): Promise<number> => {
  let closed = 0;
  for (const findingType of SYNC_FINDING_TYPES.filter((type) => !rules.isEnabled(type))) {
    closed += await svc.supportingAssets.leaveOutConnectorEvidence({ connectorId, family: FAMILY_OF_TYPE[findingType], reason: LEFT_OUT_REASON });
  }
  return closed;
};

/** Withdraws the findings a rule's condition leaves out of a type it keeps. Returns the number of findings closed. */
export const leaveOutFindings = async (
  svc: SyncRulesServices,
  connectorId: string,
  findingType: SyncFindingType,
  sourceFindingIds: ReadonlyArray<string>,
): Promise<number> => (sourceFindingIds.length === 0
  ? 0
  : svc.supportingAssets.leaveOutConnectorEvidence({ connectorId, family: FAMILY_OF_TYPE[findingType], sourceFindingIds, reason: LEFT_OUT_REASON }));

/**
 * Hands back what an earlier rule withdrew of these types, where no rule narrows them now, for a
 * reader that looks back a limited time and would never deliver an older finding again.
 */
export const takeBackTypes = async (
  svc: SyncRulesServices,
  connectorId: string,
  rules: SyncRuleSet,
  findingTypes: ReadonlyArray<SyncFindingType>,
): Promise<void> => {
  for (const findingType of findingTypes) {
    // Admitting a finding of no known scanner is admitting every finding of the type.
    if (rules.admits(findingType, { scanner: null })) {
      await svc.supportingAssets.takeBackConnectorEvidence({ connectorId, family: FAMILY_OF_TYPE[findingType] });
    }
  }
};
