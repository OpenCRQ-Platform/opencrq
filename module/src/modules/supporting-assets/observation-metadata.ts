import { z } from 'zod';
import type { JournalRecord } from '../../db/journal-value';
import type { ObservationMetadataType } from './constants';
import type { ObservationMetadataEntry } from './observation-message';
import { OBSERVATION_METADATA_VALUE_MAX_LENGTH } from './constants';

/** An entry of an observation's metadata as stored: its value written as text, whatever its type. */
export interface StoredMetadataEntry {
  label: string,
  value: string,
  type: ObservationMetadataType,
}

const isoDate = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);

const isWebUrl = (value: string): boolean => {
  if (!URL.canParse(value)) {
    return false;
  }
  const { protocol } = new URL(value);
  return protocol === 'http:' || protocol === 'https:';
};

const valueFits = ({ value, type }: ObservationMetadataEntry): boolean => {
  switch (type) {
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'text':
      return typeof value === 'string' && value.trim().length > 0 && value.length <= OBSERVATION_METADATA_VALUE_MAX_LENGTH;
    case 'date':
      return typeof value === 'string' && isoDate.safeParse(value.trim()).success;
    case 'url':
      return typeof value === 'string' && value.length <= OBSERVATION_METADATA_VALUE_MAX_LENGTH && isWebUrl(value.trim());
  }
};

const labelKey = (label: string): string => label.trim().toLowerCase();

/**
 * A label is also the entry's id, so two entries of one message never share it, whatever its case.
 * A url is a web address: the screens render it as a link.
 */
export const metadataIsValid = (entries: ReadonlyArray<ObservationMetadataEntry>): boolean =>
  entries.every((entry) => entry.label.trim().length > 0 && valueFits(entry))
  && new Set(entries.map((entry) => labelKey(entry.label))).size === entries.length;

export const storedMetadataOf = (entries: ReadonlyArray<ObservationMetadataEntry>): Array<StoredMetadataEntry> =>
  entries.map(({ label, value, type }) => ({ label: label.trim(), value: typeof value === 'string' ? value.trim() : String(value), type }));

export const metadataJournalValue = ({ label, value, type }: StoredMetadataEntry): JournalRecord => ({ label, value, type });

/** The entry OpenCRQ's own adapters name the port of an observation by. */
export const portMetadata = (port: number): ObservationMetadataEntry => ({ label: 'Port', value: port, type: 'number' });
