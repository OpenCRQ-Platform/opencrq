import type { IntegrationSource } from '../integration-settings/constants';

/** The kinds of finding a synchronization rule can switch. Credentials are never one of them. */
export const SYNC_FINDING_TYPES = ['cve', 'weakness', 'tls_pqc_check', 'security_result'] as const;
export type SyncFindingType = (typeof SYNC_FINDING_TYPES)[number];

/** What a rule can narrow a type by. A condition is listed for a type only once its source sends the data it reads. */
export const SYNC_RULE_CONDITIONS = ['scanner'] as const;
export type SyncRuleCondition = (typeof SYNC_RULE_CONDITIONS)[number];

interface SyncRuleCapability {
  findingType: SyncFindingType,
  conditions: ReadonlyArray<SyncRuleCondition>,
}

/** The types each connector lets an administrator choose, in the order a settings screen lists them. */
export const CONNECTOR_SYNC_RULE_CAPABILITIES = {
  openaev: [
    { findingType: 'cve', conditions: ['scanner'] },
    { findingType: 'weakness', conditions: ['scanner'] },
    { findingType: 'tls_pqc_check', conditions: [] },
    { findingType: 'security_result', conditions: [] },
  ],
} as const satisfies Partial<Record<IntegrationSource, ReadonlyArray<SyncRuleCapability>>>;
export type SyncRuleSource = keyof typeof CONNECTOR_SYNC_RULE_CAPABILITIES;

export const hasSyncRules = (source: string): source is SyncRuleSource => source in CONNECTOR_SYNC_RULE_CAPABILITIES;

export const syncRuleCapabilities = (source: SyncRuleSource): ReadonlyArray<SyncRuleCapability> => CONNECTOR_SYNC_RULE_CAPABILITIES[source];

export const SYNC_RULE_MAX_SCANNERS = 100;
export const SYNC_RULE_SCANNER_MAX_LENGTH = 200;
