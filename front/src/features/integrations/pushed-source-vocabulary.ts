import { t } from '@lingui/core/macro';
import type { FindingSourceCallRefusal, ObservationRefusal } from '@app/module/client';

const refusalSentence = (reason: ObservationRefusal): string => {
  switch (reason) {
    case 'invalid_message': return t`Not a valid observation message`;
    case 'unknown_version': return t`A version of the message OpenCRQ does not read`;
    case 'result_not_allowed': return t`A result on a kind that takes none`;
    case 'result_missing': return t`A test without its result`;
    case 'status_not_allowed': return t`A status its kind does not take`;
    case 'subject_missing': return t`Neither a code nor a name`;
    case 'subject_not_cve': return t`A vulnerability whose code is not a CVE id`;
    case 'location_invalid': return t`A location that is not valid`;
    case 'tests_contradict_kind': return t`An attack simulation naming nothing it tests, or a compliance check naming an attack`;
    case 'moved_asset': return t`Its id was first sent on another asset`;
    case 'closing_not_allowed': return t`A closing statement from a source that sends its own closings`;
  }
};

const callRefusalSentence = (reason: FindingSourceCallRefusal): string => {
  switch (reason) {
    case 'rate_limited': return t`Over 60 calls a minute`;
    case 'too_many_at_once': return t`Over 4 calls at once`;
    case 'body_too_large': return t`A body over 1 MiB`;
    case 'not_json': return t`A body that is not JSON`;
    case 'too_many_messages': return t`More than 200 messages`;
    case 'invalid_request': return t`Not a batch of messages`;
  }
};

const isCode = <V extends string>(codes: ReadonlyArray<V>, value: string): value is V => (codes as ReadonlyArray<string>).includes(value);

const OBSERVATION_REFUSALS: ReadonlyArray<ObservationRefusal> = [
  'invalid_message', 'unknown_version', 'result_not_allowed', 'result_missing', 'status_not_allowed', 'subject_missing',
  'subject_not_cve', 'location_invalid', 'tests_contradict_kind', 'moved_asset', 'closing_not_allowed',
];

const CALL_REFUSALS: ReadonlyArray<FindingSourceCallRefusal> = ['rate_limited', 'too_many_at_once', 'body_too_large', 'not_json', 'too_many_messages', 'invalid_request'];

const assetUnknownSentence = (reason: string | null): string => {
  switch (reason) {
    case 'several_assets_match': return t`Its hints match several assets`;
    case 'hints_too_weak': return t`Its hints are too weak to name an asset: send a fully qualified name or another identifier`;
    case 'subject_unknown': return t`Its asset was found, but OpenCRQ holds no such CVE or technique`;
    case null:
    default: return t`No asset matches it`;
  }
};

/** A row of the Not applied table, read as a sentence; a code this screen does not know yet reads as itself. */
export const unappliedReason = (row: { outcome: 'refused' | 'asset_unknown' | 'call_refused', reason: string | null }): string => {
  if (row.outcome === 'asset_unknown') {
    return assetUnknownSentence(row.reason);
  }
  const reason = row.reason ?? '';
  if (row.outcome === 'call_refused') {
    return isCode(CALL_REFUSALS, reason) ? callRefusalSentence(reason) : reason;
  }
  return isCode(OBSERVATION_REFUSALS, reason) ? refusalSentence(reason) : reason;
};

export const unappliedOutcomeLabel = (outcome: 'refused' | 'asset_unknown' | 'call_refused'): string => {
  switch (outcome) {
    case 'refused': return t`Refused`;
    case 'asset_unknown': return t`Asset unknown`;
    case 'call_refused': return t`Call refused`;
  }
};

export const closingsModeLabel = (closesItself: boolean): string =>
  (closesItself ? t`Sends its own closings` : t`Sends what it sees in a scope`);

export const closingsModeDescription = (closesItself: boolean): string =>
  (closesItself ? t`Each fixed or withdrawn observation is sent as such.` : t`A closing statement closes what a scope no longer holds.`);

export const sourceTypeRefusal = (reason: 'reserved' | 'taken' | 'malformed'): string => {
  switch (reason) {
    case 'reserved': return t`Reserved: OpenCRQ ships a connector by this name.`;
    case 'taken': return t`Taken: another connector of this tenant already uses it.`;
    case 'malformed': return t`Use 2 to 32 lower case letters, digits, dashes or underscores, starting with a letter.`;
  }
};
