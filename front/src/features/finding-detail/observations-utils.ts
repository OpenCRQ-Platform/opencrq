import type { ObservationMetadataType, ObservationResult, ObservationSource, ObservationStatus } from '@app/module/client';

interface ObservationMetadataEntry {
  label: string,
  value: string,
  type: ObservationMetadataType,
}

interface MetadataFormatters {
  yes: string,
  no: string,
  formatDate: (date: string) => string,
}

export interface ObservationMetadataPart {
  label: string,
  text: string,
  /** Set only on a `url` entry whose value starts with `http://` or `https://`. */
  href: string | null,
}

const isWebUrl = (value: string): boolean => /^https?:\/\//.test(value);

const metadataText = (entry: ObservationMetadataEntry, { yes, no, formatDate }: MetadataFormatters): string => {
  if (entry.type === 'boolean') {
    if (entry.value === 'true') {
      return yes;
    }
    return entry.value === 'false' ? no : entry.value;
  }
  if (entry.type === 'date') {
    return Number.isNaN(new Date(entry.value).getTime()) ? entry.value : formatDate(entry.value);
  }
  return entry.value;
};

/** An observation's metadata as the source sent it, in order, each value read as its type says. */
export const observationMetadataParts = (
  metadata: ReadonlyArray<ObservationMetadataEntry>,
  formatters: MetadataFormatters,
): Array<ObservationMetadataPart> =>
  metadata.map((entry) => ({
    label: entry.label,
    text: metadataText(entry, formatters),
    href: entry.type === 'url' && isWebUrl(entry.value) ? entry.value : null,
  }));

export const observationMetadataLine = (parts: ReadonlyArray<ObservationMetadataPart>): string | null =>
  (parts.length === 0 ? null : parts.map(({ label, text }) => `${label}: ${text}`).join(', '));

/** A standard a compliance check covers as `name id`, followed by its version when it has one. */
export const standardText = ({ name, id, version }: { name: string, id: string, version: string | null }): string =>
  `${name} ${id}${version === null ? '' : ` ${version}`}`;

/** The slug `SourceStack` draws, null for a person or a deleted connector, which it has no mark for. */
export const observationSourceSlug = (source: ObservationSource): string | null => {
  if (source === 'xtm_one') {
    return 'xtmone';
  }
  return source === 'manual' || source === 'unknown' ? null : source;
};

export const OBSERVATION_CHIPS = ['all', 'open', 'closed', 'fail', 'warning', 'pass'] as const;
export type ObservationChip = (typeof OBSERVATION_CHIPS)[number];

interface ChipReadable {
  status: ObservationStatus,
  result: ObservationResult | null,
}

export const isClosedObservation = (status: ObservationStatus): boolean => status !== 'open';

export const matchesObservationChip = (observation: ChipReadable, chip: ObservationChip): boolean => {
  switch (chip) {
    case 'all': return true;
    case 'open': return !isClosedObservation(observation.status);
    case 'closed': return isClosedObservation(observation.status);
    case 'fail':
    case 'warning':
    case 'pass': return observation.result === chip;
  }
};

/** Failed, Undetermined and Passed are an expectation's own: no other finding has a result. */
export const observationChipsOf = (expectation: boolean): ReadonlyArray<ObservationChip> =>
  (expectation ? OBSERVATION_CHIPS : OBSERVATION_CHIPS.filter((chip) => chip !== 'fail' && chip !== 'warning' && chip !== 'pass'));

export const observationChipCount = (observations: ReadonlyArray<ChipReadable>, chip: ObservationChip): number =>
  observations.filter((observation) => matchesObservationChip(observation, chip)).length;

const STATUS_RANK: Record<ObservationStatus, number> = { open: 0, fixed: 1, withdrawn: 2, not_reported: 3, retired: 4 };

export const observationStatusRank = (status: ObservationStatus): number => STATUS_RANK[status];

/** Failed first: the result a reader comes to act on, then the one that could not tell. */
export const observationResultRank = (result: ObservationResult | null): number => {
  switch (result) {
    case 'fail': return 0;
    case 'warning': return 1;
    case 'pass': return 2;
    case null: return 3;
  }
};

/** Open first, then Failed first, then the newest; the order the table opens on before any column is sorted. */
export const byObservationReading = <T extends ChipReadable & { observedAt: string | Date }>(a: T, b: T): number =>
  observationStatusRank(a.status) - observationStatusRank(b.status)
  || observationResultRank(a.result) - observationResultRank(b.result)
  || new Date(b.observedAt).getTime() - new Date(a.observedAt).getTime();

/** The names a finding's reporting sources show under: each sender, then each tool a pushed one names. */
export const reportingSourceNamesOf = (sources: ReadonlyArray<{ sourceName: string | null, subSourceName: string | null }>): Array<string> => [...new Set([
  ...sources.flatMap((s) => (s.sourceName === null ? [] : [s.sourceName])),
  ...sources.flatMap((s) => (s.subSourceName === null ? [] : [s.subSourceName])),
])];

/** The connectors the header's stack draws, each once, from one source per observation. */
export const observationStackSources = (sources: ReadonlyArray<ObservationSource>): Array<string> =>
  [...new Set(sources.flatMap((source) => {
    const slug = observationSourceSlug(source);
    return slug === null ? [] : [slug];
  }))];
