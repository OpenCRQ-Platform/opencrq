import type { EvidenceHistoryOrigin, EvidenceState, ObservationResult, ObservationStatus, SYNC_ORIGINS } from './constants';
import { exposureOf } from './observation-status';

/** Where one source of a finding stands, as `standingOfObservation` reads it. */
export interface SourceStanding {
  /** The source row's id, which settles two verdicts of one date. */
  id: string,
  /** When the source last said where it stands: its test, or the statement that closed it. */
  verdictAt: Date,
  /**
   * What its latest verdict said, whether or not the source still stands behind it: null for a test
   * that ran and could not tell.
   */
  exposed: boolean | null,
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
export interface HandEntryStanding {
  open: boolean,
  /** Who sent its latest message. */
  by: string | null,
}

const nonBlank = (value: string | null): string | null => (value === null || value.trim() === '' ? null : value.trim());

/**
 * The wording a history line takes from an observation, fixed when the line is written: a later
 * message renames the observation's campaign, never a line already written. A campaign with no name,
 * or a blank one, is not named. The handover in the repository spells it again in SQL.
 */
export const historyReasonOf = (reason: string | null, campaignName: string | null): string | null => {
  const named = nonBlank(campaignName);
  return reason === null || named === null ? reason : `${reason} in campaign ${named}`;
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
  campaignName: string | null,
}): SourceStanding => {
  const reporting = observation.status === 'open' || observation.status === 'fixed';
  return {
    id: observation.id,
    verdictAt: observation.observedAt,
    exposed: reporting ? exposureOf(observation) : observation.isExposed,
    reporting,
    reason: historyReasonOf(observation.reason, observation.campaignName),
  };
};

/**
 * The closing the platform writes on a finding nothing observes any more: no source, and no entry by
 * hand still open. A person's decision stands, and so does a finding a person handed back, which only
 * a source may speak for again.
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
 * Otherwise it is undetermined while a source still reports a test that could not tell, not exposed
 * while a source still reports it, and no longer reported once none does. A person's decision stands
 * until handed back, and a handed-back finding hears only what a source said after the handover,
 * keeping the person's state until one has.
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
  const exposed = reporting.filter((source) => source.exposed === true);
  const undetermined = reporting.filter((source) => source.exposed === null);
  let derived: DerivedFindingState;
  if (exposed.length > 0) {
    const opening = earliest(exposed);
    derived = { state: 'applicable', origin: 'exposed', observedAt: opening.verdictAt, reason: opening.reason };
  } else if (reporting.length > 0) {
    const closing = latest(heard.filter((source) => source.reporting || source.exposed === true));
    derived = undetermined.length > 0
      ? { state: 'dismissed', origin: 'undetermined', observedAt: closing.verdictAt, reason: latest(undetermined).reason }
      : { state: 'dismissed', origin: 'not_exposed', observedAt: closing.verdictAt, reason: latest(reporting).reason };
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
 * `entered` row, or, as entries were stored before `entered` existed, an applicable `user` row that is
 * its finding's first, on a finding holding an observation entered by hand. Every entry holds one: the
 * upgrade that gave observations a status gave one to every finding no source reported, and none is
 * deleted since. A first `user` row without one is a decision on a finding its source filed with no
 * row of its own. The finding merge spells this rule again in SQL.
 */
export const isEntryRow = (row: FindingStateRow, isFirstRow: boolean, holdsHandObservation: boolean): boolean =>
  row.origin === 'entered' || (row.origin === 'user' && row.state === 'applicable' && isFirstRow && holdsHandObservation);

/**
 * The history row a finding calls for, its observation entered by hand included.
 *
 * A person who says a finding is there holds it applicable while their observation stays open,
 * whatever its sources report, through an `entered` row: no decision, since it lasts only as long as
 * the observation. Once that closes the sources give the state from what they last said, a handover
 * before the entry included, or the finding is no longer reported when none is left. A person's
 * decision stands whatever the entry does.
 *
 * `sources` are every observation but the one entered by hand.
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
  const entryRow = latestRow !== null && isEntryRow(latestRow, params.latestIsFirstRow, handEntry !== null);
  if (latestRow?.origin === 'user' && !entryRow) {
    return null;
  }
  if (handEntry?.open) {
    return entryRow ? null : { state: 'applicable', origin: 'entered', observedAt: params.now, reason: null, changedByUserId: handEntry.by };
  }
  const read: FindingStateRow | null = entryRow && latestRow !== null ? { state: latestRow.state, origin: 'entered' } : latestRow;
  const handedBackAt = entryRow ? null : params.handedBackAt;
  return params.sources.length === 0
    ? closingOfUnobservedFinding(read, handedBackAt, params.now, params.retirementReason)
    : deriveFindingState({ sources: params.sources, latest: read, handedBackAt, retirementReason: params.retirementReason });
};
