import type { EvidenceHistoryOrigin, EvidenceState, ObservationResult, ObservationStatus, SYNC_ORIGINS } from './constants';

/** Where one source of a finding stands, as `standingOfObservation` reads it. */
export interface SourceStanding {
  /** The source row's id, which settles two verdicts of one date. */
  id: string,
  /** When the source last said where it stands: its test, or the statement that closed it. */
  verdictAt: Date,
  /** What its latest verdict said, whether or not the source still stands behind it. */
  exposed: boolean,
  reporting: boolean,
  reason: string | null,
}

export interface FindingStateRow {
  state: EvidenceState,
  origin: EvidenceHistoryOrigin,
}

export interface DerivedFindingState {
  state: EvidenceState,
  origin: (typeof SYNC_ORIGINS)[number] | 'entered',
  observedAt: Date,
  reason: string | null,
  /** The person who entered the finding, on an `entered` row only. */
  changedByUserId?: string | null,
}

/** The observation entered by hand on a finding, which never speaks for its state as a source does. */
/** The observations entered by hand on a finding: whether one is open, and who entered the latest open one, when. */
export interface HandEntryStanding {
  open: boolean,
  by: string | null,
  at: Date,
}

const nonBlank = (value: string | null): string | null => (value === null || value.trim() === '' ? null : value.trim());

/**
 * The wording a history line takes from an observation, fixed when the line is written: a later run
 * renames the observation's run, never a line already written. A run with no name, or a blank one, is
 * not named: an observation stored before runs had a name of their own already names it in its reason.
 * The handover in the repository spells it again in SQL.
 */
export const historyReasonOf = (reason: string | null, runName: string | null): string | null => {
  const named = nonBlank(runName);
  return reason === null || named === null ? reason : `${reason} in simulation ${named}`;
};

/**
 * Where an observation stands, from its stored status alone: reporting while `open` or `fixed`, dated
 * by `observed_at`. `exposed` is its last verdict even once closed, since an exposure lasted until
 * the source stopped standing behind it.
 */
export const standingOfObservation = (observation: {
  id: string,
  status: ObservationStatus,
  result: ObservationResult | null,
  isExposed: boolean,
  observedAt: Date,
  reason: string | null,
  runName: string | null,
}): SourceStanding => {
  const reporting = observation.status === 'open' || observation.status === 'fixed';
  return {
    id: observation.id,
    verdictAt: observation.observedAt,
    exposed: reporting ? observation.status === 'open' && observation.result !== 'pass' : observation.isExposed,
    reporting,
    reason: historyReasonOf(observation.reason, observation.runName),
  };
};

/**
 * The closing the platform writes on a finding left with no observation but a closed entry by hand, if any. A person's decision
 * stands, and so does a finding a person handed back, which only a source may speak for again.
 */
export const closingOfUnobservedFinding = (
  latest: FindingStateRow | null,
  handedBackAt: Date | null,
  now: Date,
  reason: string | null,
): DerivedFindingState | null =>
  handedBackAt !== null || latest?.origin === 'user' || latest?.origin === 'no_longer_reported'
    ? null
    : { state: 'dismissed', origin: 'no_longer_reported', observedAt: now, reason };

// By verdict date, then by id, so the source whose wording a row carries never depends on the
// order the sources were read in.
const byVerdictAt = (a: SourceStanding, b: SourceStanding): number =>
  a.verdictAt.getTime() - b.verdictAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const earliest = (sources: ReadonlyArray<SourceStanding>): SourceStanding =>
  sources.reduce((a, b) => (byVerdictAt(b, a) < 0 ? b : a));

const latest = (sources: ReadonlyArray<SourceStanding>): SourceStanding =>
  sources.reduce((a, b) => (byVerdictAt(b, a) > 0 ? b : a));

/**
 * The history row a finding's sources call for, or null when its latest row already says it.
 *
 * A finding is exposed while any source still reports it exposed: one open attack path is enough.
 * Otherwise it is not exposed while a source still reports it, and no longer reported once none
 * does. A person's decision stands until handed back, and a handed-back finding hears only what a
 * source said after the handover, keeping the person's state until one has.
 *
 * `observedAt` is when the change happened by the sources' own clocks: the first exposed verdict
 * opens an exposure, and the last verdict closes one, counting the silence of a source that last
 * said exposed, since the exposure lasted until then.
 */
export const deriveFindingState = (params: {
  sources: ReadonlyArray<SourceStanding>,
  latest: FindingStateRow | null,
  handedBackAt: Date | null,
  retirementReason: string | null,
}): DerivedFindingState | null => {
  if (params.latest?.origin === 'user') {
    return null;
  }
  const { handedBackAt } = params;
  const heard = handedBackAt === null
    ? params.sources
    : params.sources.filter((source) => source.verdictAt.getTime() > handedBackAt.getTime());
  if (heard.length === 0) {
    return null;
  }

  const reporting = heard.filter((source) => source.reporting);
  const exposed = reporting.filter((source) => source.exposed);
  let derived: DerivedFindingState;
  if (exposed.length > 0) {
    const opening = earliest(exposed);
    derived = { state: 'applicable', origin: 'exposed', observedAt: opening.verdictAt, reason: opening.reason };
  } else if (reporting.length > 0) {
    const closing = latest(heard.filter((source) => source.reporting || source.exposed));
    derived = { state: 'dismissed', origin: 'not_exposed', observedAt: closing.verdictAt, reason: latest(reporting).reason };
  } else {
    derived = { state: 'dismissed', origin: 'no_longer_reported', observedAt: latest(heard).verdictAt, reason: params.retirementReason };
  }

  // A sync cause names its state, so the same cause is the same row.
  if (params.latest?.origin === derived.origin) {
    return null;
  }
  return derived;
};

/**
 * Whether a history row is the one an entry by hand wrote rather than a person's decision: an
 * `entered` row, or a `user` row that is its finding's first, as entries were stored before `entered`
 * existed. Only an entry writes a finding's first row as a person: a source writes a sync row.
 */
export const isEntryRow = (origin: EvidenceHistoryOrigin, isFirstRow: boolean): boolean =>
  origin === 'entered' || (origin === 'user' && isFirstRow);

/**
 * The history row a finding calls for, its observation entered by hand included.
 *
 * A person who says a finding is there holds it applicable while their observation stays open,
 * whatever its sources report, through an `entered` row: no decision, since it lasts only as long as
 * the observation. Once that closes the sources give the state, or the finding is no longer reported
 * when none is left. A person's decision stands whatever the entry does. An entry stored as a `user`
 * row (`isEntryRow`) reads as an `entered` row.
 *
 * `sources` are every observation but the ones entered by hand.
 */
export const deriveFindingRow = (params: {
  sources: ReadonlyArray<SourceStanding>,
  latest: FindingStateRow | null,
  latestIsFirstRow: boolean,
  handEntry: HandEntryStanding | null,
  handedBackAt: Date | null,
  retirementReason: string | null,
  now: Date,
}): DerivedFindingState | null => {
  const { latest: latestRow, handEntry } = params;
  const entryRow = latestRow !== null && handEntry !== null && isEntryRow(latestRow.origin, params.latestIsFirstRow);
  if (latestRow?.origin === 'user' && !entryRow) {
    return null;
  }
  if (handEntry?.open) {
    return entryRow ? null : { state: 'applicable', origin: 'entered', observedAt: handEntry.at, reason: null, changedByUserId: handEntry.by };
  }
  const read: FindingStateRow | null = entryRow && latestRow !== null ? { state: latestRow.state, origin: 'entered' } : latestRow;
  return params.sources.length === 0
    ? closingOfUnobservedFinding(read, params.handedBackAt, params.now, params.retirementReason)
    : deriveFindingState({ sources: params.sources, latest: read, handedBackAt: params.handedBackAt, retirementReason: params.retirementReason });
};
