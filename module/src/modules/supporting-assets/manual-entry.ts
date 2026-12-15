import type { ObservationMessage } from './observation-message';
import { OBSERVATION_MESSAGE_VERSION } from './observation-message';

export interface ManualEntry {
  id: string,
  observedAt: Date,
  assetId: string,
  cveCode: string,
}

const manualMessage = (entry: ManualEntry, status: 'open' | 'withdrawn'): ObservationMessage => ({
  version: OBSERVATION_MESSAGE_VERSION,
  id: entry.id,
  observedAt: entry.observedAt,
  asset: { assetId: entry.assetId },
  kind: 'vulnerability',
  subject: { code: entry.cveCode },
  status,
});

/** The message of a finding a person adds by hand: the CVE they name, open. */
export const manualEntryMessages = (entries: ReadonlyArray<ManualEntry>): Array<ObservationMessage> =>
  entries.map((entry) => manualMessage(entry, 'open'));

/**
 * The message by which a person says a finding entered by hand is no longer there, under the id of the
 * observation it closes. `withdrawn` moves its status and its dates and keeps what it said.
 */
export const manualClosingMessages = (entries: ReadonlyArray<ManualEntry>): Array<ObservationMessage> =>
  entries.map((entry) => manualMessage(entry, 'withdrawn'));
