import type { EvidenceHistoryOrigin } from '@app/module/client';
import type { FlawKind } from './dismissal-vocabulary';

/** What a history row's cause says about the row, read by every label, date and title that depends on it. */
export interface CauseFacts {
  /** The finding's sources wrote it, not a person. */
  bySync: boolean,
  /** A test result caused it, so its `observedAt` is the date of a test. */
  byTest: boolean,
  /** No source reports the finding any more. */
  retirement: boolean,
  /** A person decided the state; handing the finding back is not a decision. */
  decision: boolean,
  /** A person handed the finding back to its sources. */
  handover: boolean,
  /** A person entered the finding by hand, which is no decision. */
  entry: boolean,
}

/** The one place a cause is read: a cause added to `EVIDENCE_HISTORY_ORIGINS` stops this compiling until it is placed. */
export const causeFacts = (origin: EvidenceHistoryOrigin): CauseFacts => {
  switch (origin) {
    case 'exposed':
    case 'not_exposed':
    case 'undetermined':
      return { bySync: true, byTest: true, retirement: false, decision: false, handover: false, entry: false };
    case 'no_longer_reported':
      return { bySync: true, byTest: false, retirement: true, decision: false, handover: false, entry: false };
    case 'user':
      return { bySync: false, byTest: false, retirement: false, decision: true, handover: false, entry: false };
    case 'reset':
      return { bySync: false, byTest: false, retirement: false, decision: false, handover: true, entry: false };
    case 'entered':
      return { bySync: false, byTest: false, retirement: false, decision: false, handover: false, entry: true };
    default:
      return origin satisfies never;
  }
};

/** A history row as the server marks it: `isEntry` is its reading of an entry by hand, an old one stored as a `user` row included. */
export interface MarkedHistoryRow {
  origin: EvidenceHistoryOrigin,
  isEntry: boolean,
}

/** The cause of a history row, an entry by hand stored before `entered` existed read as one. */
export const historyRowCause = (row: MarkedHistoryRow): EvidenceHistoryOrigin => (row.isEntry ? 'entered' : row.origin);

/** Whether the latest row of a history, chronological as stored, is a person's decision. */
export const latestIsDecision = (history: ReadonlyArray<MarkedHistoryRow>): boolean => {
  const latest = history.at(-1);
  return latest !== undefined && causeFacts(historyRowCause(latest)).decision;
};

/** Whether a row of a chronological history follows an earlier entry by hand. */
export const enteredBefore = (history: ReadonlyArray<MarkedHistoryRow>, index: number): boolean =>
  history.slice(0, Math.max(index, 0)).some((row) => row.isEntry);

/**
 * Why a dismissed finding is dismissed: no connector reports it any more, its last test was
 * prevented or detected, its last test could not tell, or a person set it aside. A source reports a CVE or a weakness exposed or
 * not at all, so neither ever reads as not exposed. A finding with no history reads as set aside.
 */
export type DismissalCause = 'no_longer_reported' | 'not_exposed' | 'undetermined' | 'set_aside';

export const dismissalCause = (kind: FlawKind, origin: EvidenceHistoryOrigin | null | undefined): DismissalCause => {
  const facts = origin == null ? null : causeFacts(origin);
  if (facts?.retirement || (facts?.byTest && kind === 'cve')) {
    return 'no_longer_reported';
  }
  if (facts?.byTest) {
    return origin === 'undetermined' ? 'undetermined' : 'not_exposed';
  }
  return 'set_aside';
};
