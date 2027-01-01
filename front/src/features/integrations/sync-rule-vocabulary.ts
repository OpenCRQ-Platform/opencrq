import type { SyncFindingType } from '@app/module/client';
import { t } from '@lingui/core/macro';

export interface SyncRuleState {
  enabled: boolean,
  scanners: Array<string> | null,
}

export const syncFindingTypeLabel = (findingType: SyncFindingType): string => {
  switch (findingType) {
    case 'cve': return t`CVEs`;
    case 'weakness': return t`Weaknesses`;
    case 'tls_pqc_check': return t`TLS and post-quantum checks`;
    case 'security_result': return t`Prevention and detection results`;
    default: return findingType satisfies never;
  }
};

/** A source names a scanner by a key (`openaev_nmap`): the scanner's own part of it, as a name. */
export const scannerLabel = (scanner: string): string => {
  const words = scanner.replace(/^openaev[_-]/, '').split(/[_-]+/).filter((word) => word !== '').join(' ');
  return words === '' ? scanner : words.charAt(0).toUpperCase() + words.slice(1);
};

/** What a rule synchronizes, in a few words. */
export const syncRuleSummary = ({ enabled, scanners }: SyncRuleState): string => {
  if (!enabled) {
    return t`Not synchronized`;
  }
  if (scanners === null) {
    return t`All synchronized`;
  }
  const names = scanners.map(scannerLabel).join(', ');
  return t`Only from ${names}`;
};
