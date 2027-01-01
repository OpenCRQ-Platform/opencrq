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

/**
 * What a rule synchronizes, in a few words. It stands beside the name of a type, whose gender and number
 * differ from one type to the next in some languages: the context asks for words that agree with none.
 */
export const syncRuleSummary = ({ enabled, scanners }: SyncRuleState): string => {
  if (!enabled) {
    return t({ message: 'Not synchronized', context: 'synchronization rule of a type of finding' });
  }
  if (scanners === null) {
    return t({ message: 'All synchronized', context: 'synchronization rule of a type of finding' });
  }
  const names = scanners.map(scannerLabel).join(', ');
  return t`Only from ${names}`;
};
