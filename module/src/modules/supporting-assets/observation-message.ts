import type { FindingDefinitionKind, ObservationResult, ObservationStatus } from './constants';
import type { ReportedSoftware } from './types';

export const OBSERVATION_MESSAGE_VERSION = '1.0';

export const OBSERVATION_LOCATION_TEXT_MAX_LENGTH = 2048;
export const OBSERVATION_PROTOCOL_MAX_LENGTH = 32;

const CVE_CODE = /^CVE-\d{4}-\d+$/;

export interface ObservationLocation {
  port?: number | null,
  protocol?: string | null,
  path?: string | null,
  url?: string | null,
}

/**
 * What one source says about one observation. The tenant, the source and the registration come from
 * whoever sends it, never from the message.
 */
export interface ObservationMessage {
  version: string,
  /** The source's own id for the observation, bound at its first message to its asset and subject. */
  id: string,
  /** Absent on a closing the source does not date, which then takes the time it is received. */
  observedAt?: Date | null,
  asset: { sourceAssetId: string } | { assetId: string },
  kind: FindingDefinitionKind,
  subject: { namespace?: string | null, code?: string | null, name?: string | null },
  /** On an expectation only. */
  result?: ObservationResult | null,
  status: ObservationStatus,
  scope?: string,
  location?: ObservationLocation,
  reason?: string | null,
  externalReference?: string | null,
  reportedSeverity?: string | null,
  /** This and the next three replace the values held unless the source holds a newer observation, and clear when absent. */
  reportedCweIds?: ReadonlyArray<string> | null,
  installedVersion?: string | null,
  fixedVersion?: string | null,
  fixAvailable?: boolean | null,
  pushedSource?: string | null,
  readsVersion?: boolean,
  sourceInjectorContractId?: string | null,
  software?: ReadonlyArray<ReportedSoftware>,
}

export const OBSERVATION_STATUSES_BY_KIND: Readonly<Record<FindingDefinitionKind, ReadonlyArray<ObservationStatus>>> = {
  vulnerability: ['open', 'fixed', 'withdrawn', 'not_reported'],
  misconfiguration: ['open', 'fixed', 'withdrawn', 'not_reported'],
  expectation: ['open', 'retired'],
};

export const isClosingStatus = (status: ObservationStatus): boolean => status !== 'open';

export type ObservationRefusal =
  | 'unknown_version'
  | 'result_not_allowed'
  | 'result_missing'
  | 'status_not_allowed'
  | 'subject_missing'
  | 'subject_not_cve'
  | 'namespace_not_allowed'
  | 'location_invalid'
  | 'moved_asset'
  | 'moved_subject';

export type ObservationIgnoredReason = 'older' | 'never_opened' | 'already_closed';

export type ObservationAnswer =
  | { outcome: 'accepted' }
  | { outcome: 'ignored', reason: ObservationIgnoredReason }
  | { outcome: 'refused', reason: ObservationRefusal }
  | { outcome: 'asset_unknown' };

export interface ObservationNamespaces {
  namespaces: ReadonlyArray<string>,
  defaultNamespace: string,
}

export const messageNamespace = (message: Pick<ObservationMessage, 'subject'>, allowed: ObservationNamespaces): string =>
  message.subject.namespace?.trim() || allowed.defaultNamespace;

const isBlank = (value: string | null | undefined): boolean => !value?.trim();

const tooLong = (value: string | null | undefined, max: number): boolean => (value ?? '').length > max;

const locationIsValid = (location: ObservationLocation | undefined): boolean => {
  if (location === undefined) {
    return true;
  }
  const { port } = location;
  if (port !== undefined && port !== null && (!Number.isInteger(port) || port < 1 || port > 65_535)) {
    return false;
  }
  return !tooLong(location.protocol, OBSERVATION_PROTOCOL_MAX_LENGTH)
    && !tooLong(location.path, OBSERVATION_LOCATION_TEXT_MAX_LENGTH)
    && !tooLong(location.url, OBSERVATION_LOCATION_TEXT_MAX_LENGTH);
};

/** Why a message is refused on its own content, or null when it may be applied. */
export const validateObservationMessage = (message: ObservationMessage, allowed: ObservationNamespaces): ObservationRefusal | null => {
  if (message.version !== OBSERVATION_MESSAGE_VERSION) {
    return 'unknown_version';
  }
  const hasResult = message.result !== undefined && message.result !== null;
  if (message.kind === 'expectation' ? !hasResult : hasResult) {
    return message.kind === 'expectation' ? 'result_missing' : 'result_not_allowed';
  }
  if (!OBSERVATION_STATUSES_BY_KIND[message.kind].includes(message.status)) {
    return 'status_not_allowed';
  }
  if (isBlank(message.subject.code) && isBlank(message.subject.name)) {
    return 'subject_missing';
  }
  if (message.kind === 'vulnerability' && !CVE_CODE.test(message.subject.code?.trim().toUpperCase() ?? '')) {
    return 'subject_not_cve';
  }
  if (!allowed.namespaces.includes(messageNamespace(message, allowed))) {
    return 'namespace_not_allowed';
  }
  if (!locationIsValid(message.location)) {
    return 'location_invalid';
  }
  return null;
};

/**
 * Adds to `tally` the messages that were not accepted, by outcome and reason (`refused:subject_missing`),
 * so a sender can report them once per run without naming what they carried.
 */
export const tallyUnapplied = (tally: Map<string, number>, answers: ReadonlyArray<{ answer: ObservationAnswer }>): Map<string, number> => {
  for (const { answer } of answers) {
    if (answer.outcome !== 'accepted') {
      const key = 'reason' in answer ? `${answer.outcome}:${answer.reason}` : answer.outcome;
      tally.set(key, (tally.get(key) ?? 0) + 1);
    }
  }
  return tally;
};
