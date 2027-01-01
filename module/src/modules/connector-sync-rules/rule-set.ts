import type { SyncFindingType, SyncRuleSource } from './constants';
import { syncRuleCapabilities } from './constants';

export interface SyncRule {
  findingType: SyncFindingType,
  enabled: boolean,
  /** The only scanners whose findings are synchronized; null for every scanner. */
  scanners: Array<string> | null,
  /** When an administrator last changed the rule; null while it is the default. */
  changedAt: Date | null,
}

/** What a rule reads of a finding. */
export interface SyncRuleSubject {
  /** Null when the source does not say which scanner reported the finding. */
  scanner: string | null,
}

export interface SyncRuleSet {
  rules: ReadonlyArray<SyncRule>,
  isEnabled: (findingType: SyncFindingType) => boolean,
  /** Whether the finding is synchronized. A condition on a scanner leaves out a finding whose scanner is unknown. */
  admits: (findingType: SyncFindingType, subject: SyncRuleSubject) => boolean,
  /**
   * The latest change among these types' enabled rules, which a complete read of them has to follow
   * to import what newly matches. Null when none changed. A disabled type needs no read.
   */
  readRequiredSince: (findingTypes: ReadonlyArray<SyncFindingType>) => Date | null,
}

/** The rules in force: each type the connector offers, a type with no stored rule synchronized whole. */
export const withDefaultRules = (source: SyncRuleSource, stored: ReadonlyArray<SyncRule>): Array<SyncRule> => {
  const byType = new Map(stored.map((rule) => [rule.findingType, rule]));
  return syncRuleCapabilities(source).map(({ findingType }) =>
    byType.get(findingType) ?? { findingType, enabled: true, scanners: null, changedAt: null });
};

export const syncRuleSet = (rules: ReadonlyArray<SyncRule>): SyncRuleSet => {
  const byType = new Map(rules.map((rule) => [rule.findingType, rule]));
  const isEnabled = (findingType: SyncFindingType) => byType.get(findingType)?.enabled ?? true;
  return {
    rules,
    isEnabled,
    admits: (findingType, { scanner }) => {
      const scanners = byType.get(findingType)?.scanners ?? null;
      return isEnabled(findingType) && (scanners === null || (scanner !== null && scanners.includes(scanner)));
    },
    readRequiredSince: (findingTypes) => findingTypes
      .flatMap((findingType) => {
        const rule = byType.get(findingType);
        return rule?.enabled && rule.changedAt !== null ? [rule.changedAt] : [];
      })
      .reduce<Date | null>((latest, changedAt) => (latest === null || changedAt > latest ? changedAt : latest), null),
  };
};

const sameScanners = (a: ReadonlyArray<string> | null, b: ReadonlyArray<string> | null): boolean => {
  if (a === null || b === null) {
    return a === b;
  }
  const held = new Set(a);
  return held.size === new Set(b).size && b.every((scanner) => held.has(scanner));
};

export const sameRule = (a: Pick<SyncRule, 'enabled' | 'scanners'>, b: Pick<SyncRule, 'enabled' | 'scanners'>): boolean =>
  a.enabled === b.enabled && sameScanners(a.scanners, b.scanners);
