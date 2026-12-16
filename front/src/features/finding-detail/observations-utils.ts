import type { ObservationResult, ObservationSource, ObservationStatus } from '@app/module/client';

export interface ObservationLocation {
  locationUrl: string | null,
  locationPort: number | null,
  locationProtocol: string | null,
  locationPath: string | null,
}

/** The most precise location the source gives: a URL, else the port and protocol, else a path. */
export const observationWhere = ({ locationUrl, locationPort, locationProtocol, locationPath }: ObservationLocation): string | null => {
  if (locationUrl !== null) {
    return locationUrl;
  }
  if (locationPort !== null) {
    return locationProtocol === null ? String(locationPort) : `${locationPort}/${locationProtocol}`;
  }
  return locationPath;
};

/** The slug `SourceStack` draws, null for a person or a deleted connector, which it has no mark for. */
export const observationSourceSlug = (source: ObservationSource): string | null => {
  if (source === 'xtm_one') {
    return 'xtmone';
  }
  return source === 'manual' || source === 'unknown' ? null : source;
};

export const OBSERVATION_CHIPS = ['all', 'open', 'closed', 'fail', 'pass'] as const;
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
    case 'pass': return observation.result === chip;
  }
};

/** Failed and Passed are an expectation's own: no other finding has a result. */
export const observationChipsOf = (expectation: boolean): ReadonlyArray<ObservationChip> =>
  (expectation ? OBSERVATION_CHIPS : OBSERVATION_CHIPS.filter((chip) => chip !== 'fail' && chip !== 'pass'));

export const observationChipCount = (observations: ReadonlyArray<ChipReadable>, chip: ObservationChip): number =>
  observations.filter((observation) => matchesObservationChip(observation, chip)).length;

const STATUS_RANK: Record<ObservationStatus, number> = { open: 0, fixed: 1, withdrawn: 2, not_reported: 3, retired: 4 };

export const observationStatusRank = (status: ObservationStatus): number => STATUS_RANK[status];

/** Failed first: the result a reader comes to act on. */
export const observationResultRank = (result: ObservationResult | null): number => {
  if (result === 'fail') {
    return 0;
  }
  return result === 'pass' ? 1 : 2;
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
