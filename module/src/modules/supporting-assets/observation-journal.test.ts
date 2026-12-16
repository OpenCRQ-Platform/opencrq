import { describe, expect, it } from 'vitest';
import type { HeldObservation, JournaledObservation } from './observation-journal';
import { decodeJournalValue } from '../../db/journal-value';
import { decodeObservationJournalValue, effectJournalValue, journalChanges, journalOfMessage, journalSetChanges, observationActorOf, SENDER_LINE, softwareJournalValue, statusLine } from './observation-journal';

const said: JournaledObservation = {
  status: 'open',
  result: null,
  reason: 'Reported by the scanner',
  scope: '',
  subSource: 'tenable',
  readsVersion: true,
  installedVersion: '2.4.58',
  fixedVersion: '2.4.62',
  fixAvailable: false,
  reportedSeverity: 'HIGH',
  severityLevel: 'high',
  cvssScore: 7.5,
  remediation: 'Upgrade',
  tags: ['pci'],
  reportingProduct: 'Scanner',
  reportedCweIds: ['CWE-79'],
  locationPort: 443,
  locationProtocol: 'tcp',
  locationPath: null,
  locationUrl: null,
  sourceInjectorContractId: 'contract-1',
  scenarioName: null,
};

const held: HeldObservation = { ...said, origin: 'connector', observedAt: new Date('2026-12-01T09:00:00Z'), createdBy: null };
const sent = { ...said, createdBy: null };

describe('journalChanges', () => {
  it('writes one line per field that changes, and gives back each value with its type', () => {
    const now: JournaledObservation = { ...said, status: 'fixed', fixAvailable: true, cvssScore: 9.8, tags: ['pci', 'internet'], locationPort: 8443, severityLevel: 'critical', locationPath: '/login' };

    const lines = journalChanges(said, now);

    expect(lines.map((line) => line.field)).toEqual(['status', 'fix_available', 'severity_level', 'cvss_score', 'tags', 'location_port', 'location_path']);
    expect(lines.map((line) => [decodeJournalValue(line.oldValue), decodeJournalValue(line.newValue)])).toEqual([
      ['open', 'fixed'], [false, true], ['high', 'critical'], [7.5, 9.8], [['pci'], ['pci', 'internet']], [443, 8443], [null, '/login'],
    ]);
  });

  it('writes nothing when nothing changes, an array equal element for element included', () => {
    expect(journalChanges(said, { ...said, tags: ['pci'], reportedCweIds: ['CWE-79'] })).toEqual([]);
  });

  it('tells an empty text from no text', () => {
    expect(journalChanges(said, { ...said, reason: '' })).toEqual([{ field: 'reason', oldValue: '"Reported by the scanner"', newValue: '""' }]);
  });
});

describe('journalOfMessage', () => {
  it('writes the line of the first message for an observation it creates', () => {
    expect(journalOfMessage(undefined, { ...sent, observedAt: held.observedAt })).toEqual([SENDER_LINE]);
  });

  it('writes nothing for an older message, and the changes of a newer one', () => {
    expect(journalOfMessage(held, { ...sent, cvssScore: 9.8, observedAt: new Date('2026-11-30T09:00:00Z') })).toEqual([]);
    expect(journalOfMessage(held, { ...sent, cvssScore: 9.8, observedAt: new Date('2026-12-02T09:00:00Z') }).map((line) => line.field)).toEqual(['cvss_score']);
  });

  it('keeps the injector contract held when a newer message names none', () => {
    expect(journalOfMessage(held, { ...sent, sourceInjectorContractId: null, observedAt: new Date('2026-12-02T09:00:00Z') })).toEqual([]);
  });

  it('applies a report over a closing the statement wrote, whatever its date', () => {
    expect(journalOfMessage({ ...held, status: 'not_reported' }, { ...sent, observedAt: new Date('2026-11-01T09:00:00Z') }))
      .toEqual([statusLine('not_reported', 'open')]);
  });

  it('writes a sender line for a person saying again an entry another person made, and nothing for its author', () => {
    const entry: HeldObservation = { ...held, origin: 'manual', createdBy: 'person-a' };
    const later = new Date('2026-12-02T09:00:00Z');

    expect(journalOfMessage(entry, { ...said, createdBy: 'person-b', observedAt: later })).toEqual([SENDER_LINE]);
    expect(journalOfMessage(entry, { ...said, createdBy: 'person-a', observedAt: later })).toEqual([]);
    expect(journalOfMessage(entry, { ...said, cvssScore: 9.8, createdBy: 'person-b', observedAt: later }).map((line) => line.field)).toEqual(['cvss_score']);
  });
});

describe('journalSetChanges', () => {
  const openssl = softwareJournalValue({ vendor: 'openssl', name: 'openssl', version: '3.0.1' });
  const nginx = softwareJournalValue({ vendor: null, name: 'nginx', version: '1.25.3' });

  it('writes a line per value removed, then per value added, each value given back whole', () => {
    const lines = journalSetChanges('software', [openssl], [nginx]);

    expect(lines.map(({ field, oldValue, newValue }) => [field, decodeObservationJournalValue(oldValue), decodeObservationJournalValue(newValue)])).toEqual([
      ['software', { vendor: 'openssl', name: 'openssl', version: '3.0.1' }, null],
      ['software', null, { vendor: null, name: 'nginx', version: '1.25.3' }],
    ]);
  });

  it('writes nothing for the same values in another order', () => {
    expect(journalSetChanges('software', [openssl, nginx], [nginx, openssl])).toEqual([]);
  });

  it('reads an effect whose reach moved as removed, then added', () => {
    const control = { capabilityId: 'capability-1', techniqueExternalId: null, function: null, measures: true };

    expect(journalSetChanges('effects', [effectJournalValue({ ...control, reach: 0.5 })], [effectJournalValue({ ...control, reach: 0.8 })])
      .map(({ oldValue, newValue }) => [decodeObservationJournalValue(oldValue), decodeObservationJournalValue(newValue)])).toEqual([
      [{ ...control, reach: 0.5 }, null],
      [null, { ...control, reach: 0.8 }],
    ]);
  });
});

describe('observationActorOf', () => {
  it('names the person or the service account that authenticated, and refuses an origin naming neither', () => {
    expect(observationActorOf({ type: 'client', userId: 'u-1', tenantId: 't-1' })).toEqual({ userId: 'u-1', serviceAccountId: null });
    expect(observationActorOf({ type: 'connector', serviceAccountId: 'sa-1', tenantId: 't-1' })).toEqual({ userId: null, serviceAccountId: 'sa-1' });
    expect(() => observationActorOf({ type: 'job', tenantId: 't-1', jobKind: 'openaev-findings-sync', interactive: false })).toThrow('names none');
    expect(() => observationActorOf({ type: 'system' })).toThrow('names none');
  });
});
