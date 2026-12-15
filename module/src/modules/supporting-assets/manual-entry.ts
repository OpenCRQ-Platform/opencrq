import type { ObservationMessage } from './observation-message';
import { OBSERVATION_MESSAGE_VERSION } from './observation-message';

export interface ManualEntry {
  id: string,
  observedAt: Date,
  assetId: string,
  cveCode: string,
}

/** The message of a finding a person adds by hand: the CVE they name, open. */
export const manualEntryMessages = (entries: ReadonlyArray<ManualEntry>): Array<ObservationMessage> => entries.map((entry) => ({
  version: OBSERVATION_MESSAGE_VERSION,
  id: entry.id,
  observedAt: entry.observedAt,
  asset: { assetId: entry.assetId },
  kind: 'vulnerability',
  subject: { code: entry.cveCode },
  status: 'open',
}));
