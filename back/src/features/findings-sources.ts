import type { FindingsSource } from '@app/module';
import { manualEntryMessages, seededDefenderMessages, seededTechniqueTestMessages, seededTlsPqcCheckMessages, xtmOnePushMessages, xtmOneWithdrawalMessages } from '@app/module';
import { defenderVulnerabilityMessages } from './microsoft-graph/graph-mapping-utils';
import { buildCveMessages, buildExpectationMessages } from './openaev-sync/legacy/openaev-legacy-mapping';
import { buildAttackMessages, buildVulnerabilityMessages, buildWeaknessMessages } from './openaev-sync/openaev-mapping-utils';
import { buildTlsPqcMessages } from './openaev-sync/openaev-tls-pqc';

/** Every source of findings, the platform seed's included, each turning what it read into observation messages and nothing else. */
export const FINDINGS_SOURCES = {
  'xtm-one-push': xtmOnePushMessages,
  'xtm-one-withdrawal': xtmOneWithdrawalMessages,
  'manual-entry': manualEntryMessages,
  'microsoft-defender-vulnerabilities': defenderVulnerabilityMessages,
  'openaev-vulnerabilities': buildVulnerabilityMessages,
  'openaev-weaknesses': buildWeaknessMessages,
  'openaev-tls-pqc-checks': buildTlsPqcMessages,
  'openaev-techniques': buildAttackMessages,
  'openaev-legacy-techniques': buildExpectationMessages,
  'openaev-legacy-vulnerabilities': buildCveMessages,
  'platform-seed-defender-vulnerabilities': seededDefenderMessages,
  'platform-seed-technique-tests': seededTechniqueTestMessages,
  'platform-seed-tls-pqc-checks': seededTlsPqcCheckMessages,
} as const satisfies Record<string, FindingsSource<never>>;
