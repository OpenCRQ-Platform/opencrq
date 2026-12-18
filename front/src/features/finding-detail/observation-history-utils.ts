import type { ObservationResult, ObservationSeverityLevel, ObservationStatus, TechniqueRole } from '@app/module/client';
import { OBSERVATION_RESULT_VALUES, OBSERVATION_SEVERITY_LEVELS, OBSERVATION_STATUS_VALUES, sourceWordsOf, TECHNIQUE_ROLE_VALUES } from '@app/module/client';
import { standardText } from './observations-utils';

/** The most lines the drawer asks for, the newest: the endpoint's own cap. */
export const JOURNAL_PAGE_LIMIT = 500;

type JournalRecordValue = Readonly<Record<string, string | number | boolean | null>>;
type JournalValue = string | number | boolean | ReadonlyArray<number | null> | ReadonlyArray<string> | JournalRecordValue | null;

export interface JournalItem {
  id: string,
  field: string | null,
  before: JournalValue,
  after: JournalValue,
  observedAt: string | Date,
  userName: string | null,
  serviceAccountName: string | null,
}

/** A value as the drawer words it: a code to translate, or text the source or the catalogue wrote. */
export type JournalValueText =
  | { kind: 'none' }
  | { kind: 'text', text: string }
  | { kind: 'yes' }
  | { kind: 'no' }
  | { kind: 'status', status: ObservationStatus }
  | { kind: 'result', result: ObservationResult }
  | { kind: 'severity', level: ObservationSeverityLevel }
  | { kind: 'technique', techniqueExternalId: string, role: TechniqueRole };

export type HistoryChange = 'first_received' | 'taken_over' | 'evidence' | Exclude<HistoryField, 'reason' | 'scope'>;

type HistoryField =
  | 'status' | 'result' | 'reason' | 'scope' | 'sub_source' | 'reads_version' | 'installed_version' | 'fixed_version' | 'fix_available'
  | 'reported_description' | 'reported_severity' | 'severity_level' | 'cvss_score' | 'remediation' | 'tags' | 'reported_cwe_ids'
  | 'campaign_name' | 'software' | 'effects' | 'techniques' | 'metadata' | 'standards';

export interface HistoryLine {
  id: string,
  observedAt: string | Date,
  change: HistoryChange,
  before: JournalValueText,
  after: JournalValueText,
  /** The account that wrote the line: a person, else a service account; null for one since deleted. */
  by: string | null,
}

const NONE: JournalValueText = { kind: 'none' };

const isRecord = (value: JournalValue): value is JournalRecordValue => value !== null && typeof value === 'object' && !Array.isArray(value);

const text = (value: string): JournalValueText => ({ kind: 'text', text: value });

const field = (record: JournalRecordValue, key: string): string | null => {
  const value = record[key];
  return value === null || value === undefined ? null : String(value);
};

const joined = (...parts: Array<string | null>): string => parts.filter((part) => part !== null && part !== '').join(' ');

type SetField = 'software' | 'metadata' | 'standards' | 'techniques' | 'effects';

const SET_FIELDS: ReadonlyArray<SetField> = ['software', 'metadata', 'standards', 'techniques', 'effects'];

const oneOf = <T extends string>(values: ReadonlyArray<T>, raw: string): raw is T => values.some((value) => value === raw);

const recordText = (change: SetField, record: JournalRecordValue): JournalValueText => {
  switch (change) {
    case 'software': return text(joined(field(record, 'vendor'), field(record, 'name'), field(record, 'version')));
    case 'metadata': return text(`${field(record, 'label') ?? ''}: ${field(record, 'value') ?? ''}`);
    case 'standards': return text(standardText({ name: field(record, 'name') ?? '', id: field(record, 'standardId') ?? '', version: field(record, 'version') }));
    case 'techniques': {
      const role = field(record, 'role');
      const id = field(record, 'techniqueExternalId') ?? '';
      return role !== null && oneOf(TECHNIQUE_ROLE_VALUES, role)
        ? { kind: 'technique', techniqueExternalId: id, role }
        : text(id);
    }
    case 'effects': {
      const reach = field(record, 'reach');
      return text(joined(field(record, 'controlExternalId') ?? field(record, 'capabilityId'), field(record, 'controlName'), field(record, 'techniqueExternalId'), reach === null ? null : `(${reach})`));
    }
  }
};

const valueText = (change: HistoryField, value: JournalValue): JournalValueText => {
  if (value === null) {
    return NONE;
  }
  if (isRecord(value)) {
    return oneOf(SET_FIELDS, change) ? recordText(change, value) : text(Object.values(value).filter((member) => member !== null).join(' '));
  }
  if (typeof value === 'boolean') {
    return value ? { kind: 'yes' } : { kind: 'no' };
  }
  if (Array.isArray(value)) {
    return value.length === 0 ? NONE : text(value.filter((item) => item !== null).join(', '));
  }
  const raw = String(value);
  if (change === 'status' && oneOf(OBSERVATION_STATUS_VALUES, raw)) {
    return { kind: 'status', status: raw };
  }
  if (change === 'result' && oneOf(OBSERVATION_RESULT_VALUES, raw)) {
    return { kind: 'result', result: raw };
  }
  if (change === 'severity_level' && oneOf(OBSERVATION_SEVERITY_LEVELS, raw)) {
    return { kind: 'severity', level: raw };
  }
  return raw === '' ? NONE : text(raw);
};

const evidenceText = (value: JournalValue): JournalValueText => {
  const words = typeof value === 'string' ? sourceWordsOf(value) : null;
  return words === null ? NONE : text(words);
};

const HISTORY_FIELDS: ReadonlySet<string> = new Set<HistoryField>([
  'status', 'result', 'reason', 'scope', 'sub_source', 'reads_version', 'installed_version', 'fixed_version', 'fix_available',
  'reported_description', 'reported_severity', 'severity_level', 'cvss_score', 'remediation', 'tags', 'reported_cwe_ids',
  'campaign_name', 'software', 'effects', 'techniques', 'metadata', 'standards',
]);

const isHistoryField = (value: string): value is HistoryField => HISTORY_FIELDS.has(value);

/**
 * An observation's journal as its drawer reads it, in the order given, newest first. A line naming no
 * field is the first message when it is the oldest of all, a person taking over the entry otherwise.
 * The scope serves the closing only and shows nowhere, and evidence OpenCRQ worded is not the
 * source's: a line holding nothing else is left out.
 */
export const historyLinesOf = (items: ReadonlyArray<JournalItem>, total: number): Array<HistoryLine> =>
  items.flatMap((item, index): Array<HistoryLine> => {
    const base = { id: item.id, observedAt: item.observedAt, by: item.userName ?? item.serviceAccountName };
    if (item.field === null) {
      const oldest = index === items.length - 1 && items.length === total;
      return [{ ...base, change: oldest ? 'first_received' : 'taken_over', before: NONE, after: NONE }];
    }
    if (!isHistoryField(item.field) || item.field === 'scope') {
      return [];
    }
    if (item.field === 'reason') {
      const before = evidenceText(item.before);
      const after = evidenceText(item.after);
      return before.kind === 'none' && after.kind === 'none' ? [] : [{ ...base, change: 'evidence', before, after }];
    }
    return [{ ...base, change: item.field, before: valueText(item.field, item.before), after: valueText(item.field, item.after) }];
  });
