import { newError } from '@app/utils';
import type { EventOrigin } from '../../security';
import type { JournalValue } from '../../db/journal-value';
import type { EvidenceSourceOrigin, ObservationStatus } from './constants';
import type { assetEvidenceSources } from './schema';
import { encodeJournalValue } from '../../db/journal-value';
import { originActor } from '../../security';
import { supersedesObservation } from './observation-ordering';

/**
 * What the journal keeps of an observation, with the name a line stores. The dates, and the run, its
 * name, the inject and the tool's reference of a test, move at every run and are left out.
 */
export const OBSERVATION_JOURNAL_FIELDS = {
  status: 'status',
  result: 'result',
  reason: 'reason',
  scope: 'scope',
  subSource: 'sub_source',
  readsVersion: 'reads_version',
  installedVersion: 'installed_version',
  fixedVersion: 'fixed_version',
  fixAvailable: 'fix_available',
  reportedSeverity: 'reported_severity',
  severityLevel: 'severity_level',
  cvssScore: 'cvss_score',
  remediation: 'remediation',
  tags: 'tags',
  reportingProduct: 'reporting_product',
  reportedCweIds: 'reported_cwe_ids',
  locationPort: 'location_port',
  locationProtocol: 'location_protocol',
  locationPath: 'location_path',
  locationUrl: 'location_url',
  sourceInjectorContractId: 'source_injector_contract_id',
  scenarioName: 'scenario_name',
} as const;

export type JournaledProperty = keyof typeof OBSERVATION_JOURNAL_FIELDS;
export type ObservationJournalField = (typeof OBSERVATION_JOURNAL_FIELDS)[JournaledProperty];

export const OBSERVATION_JOURNAL_FIELD_VALUES: ReadonlyArray<ObservationJournalField> = Object.values(OBSERVATION_JOURNAL_FIELDS);

const JOURNALED_PROPERTIES = Object.keys(OBSERVATION_JOURNAL_FIELDS).filter((key): key is JournaledProperty => Object.hasOwn(OBSERVATION_JOURNAL_FIELDS, key));

export type JournaledObservation = Pick<typeof assetEvidenceSources.$inferSelect, JournaledProperty>;

export type ObservationActor = { userId: string, serviceAccountId: null } | { userId: null, serviceAccountId: string };

export const personActor = (userId: string): ObservationActor => ({ userId, serviceAccountId: null });

export const observationActorOf = (origin: EventOrigin): ObservationActor => {
  const { userId, serviceAccountId } = originActor(origin);
  if (userId !== null && serviceAccountId === null) {
    return { userId, serviceAccountId: null };
  }
  if (serviceAccountId !== null && userId === null) {
    return { userId: null, serviceAccountId };
  }
  throw newError('An observation is written by a person or a service account, and this origin names none', { origin: origin.type });
};

export interface ObservationJournalLine {
  field: ObservationJournalField | null,
  oldValue: string | null,
  newValue: string | null,
}

const encoded = (value: JournalValue | undefined): string | null => encodeJournalValue(value ?? null);

export const journalChanges = (held: JournaledObservation, now: JournaledObservation): Array<ObservationJournalLine> =>
  JOURNALED_PROPERTIES.flatMap((property) => {
    const oldValue = encoded(held[property]);
    const newValue = encoded(now[property]);
    return oldValue === newValue ? [] : [{ field: OBSERVATION_JOURNAL_FIELDS[property], oldValue, newValue }];
  });

/** A line naming its sender and no field: an observation's first message, or a person taking over another's entry. */
export const SENDER_LINE: ObservationJournalLine = { field: null, oldValue: null, newValue: null };

export interface HeldObservation extends JournaledObservation {
  origin: EvidenceSourceOrigin,
  observedAt: Date,
  createdBy: string | null,
}

/**
 * Applies in memory the rule the source upsert (`upsertAssetEvidenceSourceBatch`) applies in SQL, and
 * must stay in step with it: a message naming no injector contract keeps the one held, and a newer
 * message of a person moves `created_by` to them, which a sender line keeps when nothing else changed.
 */
export const journalOfMessage = (
  held: HeldObservation | undefined,
  sent: JournaledObservation & { observedAt: Date, createdBy: string | null },
): Array<ObservationJournalLine> => {
  if (held === undefined) {
    return [SENDER_LINE];
  }
  if (!supersedesObservation(sent, held)) {
    return [];
  }
  const changes = journalChanges(held, { ...sent, sourceInjectorContractId: sent.sourceInjectorContractId ?? held.sourceInjectorContractId });
  return changes.length === 0 && sent.createdBy !== null && sent.createdBy !== held.createdBy ? [SENDER_LINE] : changes;
};

export const statusLine = (held: ObservationStatus, now: ObservationStatus): ObservationJournalLine =>
  ({ field: OBSERVATION_JOURNAL_FIELDS.status, oldValue: encodeJournalValue(held), newValue: encodeJournalValue(now) });
