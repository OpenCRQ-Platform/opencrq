import type { CapabilityFunction } from '../controls/capability/constants';
import type { EffectiveEdge } from '../controls/capability/effective-coverage';
import type { EvidenceState } from '../supporting-assets/schema';
import type { ControlValidation, ValidationEvidenceRow } from './engine';
import { CAPABILITY_FUNCTIONS } from '../controls/capability/constants';
import { isScoredEdge } from '../controls/capability/effective-coverage';
import { PROVEN_POSTURE_HISTORY_RETENTION_DAYS } from './constants';

const DAY_MS = 86_400_000;

interface ProvenPostureFigures {
  credited: number,
  tested: number,
  tests: number,
  heldTests: number,
}

export interface ProvenPostureCounts extends ProvenPostureFigures {
  capabilityId: string,
  function: CapabilityFunction,
}

export const provenPostureKey = (capabilityId: string, fn: CapabilityFunction): string => `${capabilityId}:${fn}`;

export const countCredited = (edges: ReadonlyArray<EffectiveEdge>): Map<string, number> => {
  const techniques = new Map<string, Set<string>>();
  for (const edge of edges.filter(isScoredEdge)) {
    const key = provenPostureKey(edge.capabilityId, edge.function);
    const covered = techniques.get(key) ?? new Set<string>();
    covered.add(edge.techniqueId);
    techniques.set(key, covered);
  }
  return new Map([...techniques].map(([key, covered]) => [key, covered.size]));
};

/** A control the derivation never reached counts tested 0: reachable and untested is a state the screen names. */
export const countProvenPosture = (
  controls: ReadonlyArray<ControlValidation>,
  credited: ReadonlyMap<string, number>,
  reachableIds: ReadonlySet<string>,
): Array<ProvenPostureCounts> => {
  const derived = new Map(controls.map((control) => [control.capabilityId, control]));
  return [...reachableIds].toSorted().flatMap((capabilityId) => CAPABILITY_FUNCTIONS.flatMap((fn) => {
    const creditedCount = credited.get(provenPostureKey(capabilityId, fn)) ?? 0;
    if (creditedCount === 0) {
      return [];
    }
    const cells = (derived.get(capabilityId)?.cells ?? []).filter((cell) => cell.function === fn);
    return [{
      capabilityId,
      function: fn,
      credited: creditedCount,
      tested: cells.length,
      tests: cells.reduce((sum, cell) => sum + cell.tests, 0),
      heldTests: cells.reduce((sum, cell) => sum + cell.heldTests, 0),
    }];
  }));
};

const sameFigures = (left: ProvenPostureFigures, right: ProvenPostureFigures): boolean =>
  left.credited === right.credited && left.tested === right.tested && left.tests === right.tests && left.heldTests === right.heldTests;

const NOTHING_CREDITED: ProvenPostureFigures = { credited: 0, tested: 0, tests: 0, heldTests: 0 };

/** A key `counts` no longer carries is owed a zero line, or its last line stays in force for coverage that is gone. */
export const linesOwed = (
  counts: ReadonlyArray<ProvenPostureCounts>,
  lastLineByKey: ReadonlyMap<string, ProvenPostureCounts>,
): Array<ProvenPostureCounts> => {
  const presentKeys = new Set(counts.map((entry) => provenPostureKey(entry.capabilityId, entry.function)));
  const moved = counts.filter((entry) => {
    const last = lastLineByKey.get(provenPostureKey(entry.capabilityId, entry.function));
    return last === undefined || !sameFigures(last, entry);
  });
  const withdrawn = [...lastLineByKey]
    .filter(([key, last]) => !presentKeys.has(key) && !sameFigures(last, NOTHING_CREDITED))
    .map(([, last]) => ({ capabilityId: last.capabilityId, function: last.function, ...NOTHING_CREDITED }));
  return [...moved, ...withdrawn];
};

export interface TimelineVerdict {
  id: string,
  /** Null for a test that could not tell, which casts no vote. */
  state: EvidenceState | null,
  /** When the test ran. */
  observedAt: Date,
  /** When a sync delivered it, which is what the replay reads the past by. */
  recordedAt: Date,
}

/** A change of a finding's state: whether it still stands in its scenario from `at` on. */
export interface TimelineStanding {
  at: Date,
  standing: boolean,
}

/** An observation reporting a result: when it was last seen, and when it closed, none while it is open. */
export interface TimelineObservation {
  seenAt: Date,
  closedAt: Date | null,
}

/** `verdicts` holds the test verdicts only, in the order they were delivered, and `standing` the changes of state in theirs. */
export interface EvidenceTimelineRow extends Omit<ValidationEvidenceRow, 'runVerdict' | 'runAt'> {
  verdicts: ReadonlyArray<TimelineVerdict>,
  standing: ReadonlyArray<TimelineStanding>,
  observations: ReadonlyArray<TimelineObservation>,
}

/** A finding no change of state has spoken for yet is applicable. */
const standsAt = (changes: ReadonlyArray<TimelineStanding>, at: Date): boolean =>
  changes.findLast((change) => change.at.getTime() <= at.getTime())?.standing ?? true;

/** As the live read's standing vote: an observation open at `at`, seen since `since` when there is a window. */
const observedOpenAt = (observations: ReadonlyArray<TimelineObservation>, at: Date, since: Date | undefined): boolean =>
  observations.some(({ seenAt, closedAt }) => (closedAt === null || closedAt.getTime() > at.getTime())
    && (since === undefined || Math.min(seenAt.getTime(), at.getTime()) >= since.getTime()));

/**
 * The evidence the live read would have returned at `at`, as far as the stored rows can tell: the
 * results still standing then, with an observation open then and seen since `since`.
 *
 * Only today's `evaluated_at` and `last_seen_at` are stored, and replays move them forward without
 * writing history. A later value is therefore read as `at` itself: the scenario kept being replayed,
 * and falling back on the verdict's date would expire cells that were re-proven all along.
 */
export const evidenceAsOf = (
  timeline: ReadonlyArray<EvidenceTimelineRow>,
  at: Date,
  since?: Date,
): Array<ValidationEvidenceRow> => timeline.flatMap(({ verdicts, standing, observations, ...row }): Array<ValidationEvidenceRow> => {
  const verdict = verdicts.findLast((candidate) => candidate.recordedAt.getTime() <= at.getTime());
  if (verdict?.state === undefined || verdict.state === null || !standsAt(standing, at) || !observedOpenAt(observations, at, since)) {
    return [];
  }
  return [{
    ...row,
    evaluatedAt: row.evaluatedAt === null || row.evaluatedAt.getTime() <= at.getTime() ? row.evaluatedAt : at,
    runVerdict: verdict.state,
    runAt: verdict.observedAt,
  }];
});

const startOfUtcDay = (instant: Date): number => Math.floor(instant.getTime() / DAY_MS) * DAY_MS;

/**
 * UTC midnights strictly after the first verdict and strictly before `now`, none older than the
 * retention, which would trim a replayed line the moment it is written.
 */
export const replayDays = (firstVerdictAt: Date | null, now: Date): Array<Date> => {
  if (firstVerdictAt === null) {
    return [];
  }
  const oldest = now.getTime() - PROVEN_POSTURE_HISTORY_RETENTION_DAYS * DAY_MS;
  const days: Array<Date> = [];
  for (
    let day = Math.max(startOfUtcDay(firstVerdictAt) + DAY_MS, Math.ceil(oldest / DAY_MS) * DAY_MS);
    day < now.getTime();
    day += DAY_MS
  ) {
    days.push(new Date(day));
  }
  return days;
};
