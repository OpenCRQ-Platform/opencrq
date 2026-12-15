import type { ExpectationType } from './constants';
import type { ObservationMessage } from './observation-message';
import { OBSERVATION_MESSAGE_VERSION } from './observation-message';

export interface ManualEntry {
  id: string,
  observedAt: Date,
  assetId: string,
  cveCode: string | null,
  technique: { externalId: string, name: string, expectationType: ExpectationType } | null,
}

/**
 * The message of a finding a person adds by hand: the CVE they name, or a technique a defence failed
 * to stop, coded as a test that names no defence family.
 */
export const manualEntryMessages = (entries: ReadonlyArray<ManualEntry>): Array<ObservationMessage> => entries.map((entry) => ({
  version: OBSERVATION_MESSAGE_VERSION,
  id: entry.id,
  observedAt: entry.observedAt,
  asset: { assetId: entry.assetId },
  ...(entry.technique === null
    ? { kind: 'vulnerability' as const, subject: { code: entry.cveCode } }
    : {
      kind: 'expectation' as const,
      subject: { code: `${entry.technique.externalId}:${entry.technique.expectationType}:`, name: entry.technique.name },
      tests: { techniques: [entry.technique.externalId], function: entry.technique.expectationType === 'detection' ? 'detect' as const : 'prevent' as const },
      result: 'fail' as const,
    }),
  status: 'open',
}));
