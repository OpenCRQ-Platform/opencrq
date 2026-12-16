import type { ConnectorSource } from '../connectors/inventory';
import type { ConnectorState } from '../connectors/status';
import xtmOneLogos from './xtm-one-logos.json';

/** Why a pushed source's call was refused whole, before any of its messages was read. */
export const FINDING_SOURCE_CALL_REFUSAL_VALUES = ['rate_limited', 'too_many_at_once', 'body_too_large', 'not_json', 'too_many_messages', 'invalid_request'] as const;
export type FindingSourceCallRefusal = (typeof FINDING_SOURCE_CALL_REFUSAL_VALUES)[number];

/** The outcomes a pushed source is shown as messages not applied: an ignored message is a replay, not a fault. */
export const UNAPPLIED_OBSERVATION_OUTCOME_VALUES = ['refused', 'asset_unknown'] as const;
export type UnappliedObservationOutcome = (typeof UNAPPLIED_OBSERVATION_OUTCOME_VALUES)[number];

/**
 * Why a message answered `asset_unknown` was not applied when its asset was found: the subject names
 * a CVE or a technique the tenant does not hold. The answer stays the one the contract gives.
 */
export const UNAPPLIED_SUBJECT_UNKNOWN = 'subject_unknown';

export const FINDING_SOURCE_ACTIVITY_RETENTION_DAYS = 7;

/** The longest asset id and hints a message not applied keeps of what it sent. */
export const UNAPPLIED_SENT_MAX_LENGTH = 512;

/** The messages not applied a call keeps, in its order: its counts still number them all. */
export const UNAPPLIED_MESSAGES_KEPT_PER_CALL = 20;

export const PUSHED_SOURCE_STATES = ['never_received', 'healthy', 'failing', 'silent'] as const satisfies ReadonlyArray<ConnectorState>;
export type PushedSourceState = (typeof PUSHED_SOURCE_STATES)[number];

interface PushedSourceStateInput {
  /** Null when no call is kept, either none was ever made or the last is older than the retention. */
  lastCall: { refusedWhole: boolean, everyMessageRefused: boolean } | null,
  /** The last call carrying a message, or the last report of one of its observations when no call is kept. */
  lastMessageAt: Date | null,
  now: Date,
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Failing reads the last call alone, so one refused call after a healthy week raises it, and the
 * next accepted call clears it. Silent is a fixed threshold: a source declares no cadence.
 */
export const derivePushedSourceState = ({ lastCall, lastMessageAt, now }: PushedSourceStateInput): PushedSourceState => {
  if (lastCall !== null && (lastCall.refusedWhole || lastCall.everyMessageRefused)) {
    return 'failing';
  }
  if (lastMessageAt === null) {
    return 'never_received';
  }
  return now.getTime() - lastMessageAt.getTime() > FINDING_SOURCE_ACTIVITY_RETENTION_DAYS * DAY_MS ? 'silent' : 'healthy';
};

const CONNECTOR_SOURCE_LOGOS: Partial<Record<ConnectorSource, string>> = {
  first: '/img/icon-first.png',
  nist: '/img/icon-nist.png',
  cisa: '/img/icon-cisa.png',
  microsoft_graph: '/img/icon-microsoft-defender.png',
  openaev: '/img/icon-openaev.png',
  opencti: '/img/icon-opencti.png',
};

const SOURCE_LOGOS: ReadonlyMap<string, string> = new Map([
  ...Object.entries(xtmOneLogos.logos).map(([name, file]): [string, string] => [name, `/img/sources/${file}`]),
  ...Object.entries(CONNECTOR_SOURCE_LOGOS),
]);

/** A source's logo: a connector's own, else the one XTM One shows for its integration of that name. */
export const sourceLogo = (name: string): string | null => SOURCE_LOGOS.get(name) ?? null;
