import { z } from 'zod';
import type { FindingDefinitionKind, ObservationStatus } from './constants';
import { CATALOGUE_EDGE_FUNCTIONS } from '../controls/capability/constants';
import {
  EXPECTATION_FUNCTION_VALUES,
  FINDING_DEFINITION_DESCRIPTION_MAX_LENGTH,
  isTestFindingKind,
  MISCONFIGURATION_DETAIL_MAX_LENGTH,
  OBSERVATION_CVSS_MAX,
  OBSERVATION_KIND_VALUES,
  OBSERVATION_RESULT_VALUES,
  OBSERVATION_SEVERITY_LEVELS,
  OBSERVATION_SOURCE_ASSET_ID_MAX_BYTES,
  OBSERVATION_STATUS_VALUES,
  REPORTED_CWE_IDS_MAX,
  TECHNIQUE_ROLE_VALUES,
} from './constants';

export const OBSERVATION_MESSAGE_VERSION = '1.0';

export const OBSERVATION_LOCATION_TEXT_MAX_LENGTH = 2048;
export const OBSERVATION_PROTOCOL_MAX_LENGTH = 32;

const CVE_CODE = /^CVE-\d{4}-\d+$/;

export const OBSERVATION_TEXT_MAX_LENGTH = 2048;
export const OBSERVATION_SHORT_TEXT_MAX_LENGTH = 64;
export const OBSERVATION_DEFENCE_FAMILY_MAX_LENGTH = 256;
export const OBSERVATION_VERSION_MAX_LENGTH = 256;
export const OBSERVATION_SOFTWARE_MAX = 256;
export const OBSERVATION_SOFTWARE_TEXT_MAX_LENGTH = 512;
export const OBSERVATION_CWE_ID = /^CWE-\d{1,12}$/;
export const OBSERVATION_TECHNIQUE_ID = /^T\d{4}(\.\d{3})?$/;

const LIST_MAX_LENGTH = 64;

/** Postgres refuses U+0000 in a text column: a message carrying it is refused here, never at the write. */
const textValue = () => z.string().refine((value) => !value.includes('\u0000'));
const text = (max = OBSERVATION_TEXT_MAX_LENGTH) => textValue().max(max).nullable().optional();
const techniqueId = z.string().regex(OBSERVATION_TECHNIQUE_ID);
const controlId = textValue().min(1).max(64);
const cweId = z.string().regex(OBSERVATION_CWE_ID);
const softwareText = textValue().max(OBSERVATION_SOFTWARE_TEXT_MAX_LENGTH);

export const OBSERVATION_HINT_MACS_MAX = 16;

/**
 * What a connector knows of an asset, each read as the identity matcher reads the same value off a
 * connector's own asset: a machine's names, cloud, hardware and directory ids, MAC addresses and
 * Defender machine id, an AI target's endpoint, an identity's directory object id or SID.
 */
const assetHints = z.strictObject({
  hostname: text(),
  fqdn: text(),
  cloudId: text(),
  hardwareUuid: text(),
  directoryDeviceId: text(),
  macAddresses: z.array(textValue().max(OBSERVATION_SHORT_TEXT_MAX_LENGTH)).max(OBSERVATION_HINT_MACS_MAX).nullable().optional(),
  defenderMachineId: text(),
  endpointUrl: text(),
  directoryObjectId: text(),
  sid: text(),
});

export type ObservationAssetHints = z.output<typeof assetHints>;

/** What a message named its asset by: the source's own id, absent when it named OpenCRQ's, and its hints. */
export interface SentAsset {
  sourceAssetId: string | null,
  hints: ObservationAssetHints | null,
}

const observedAsset = z.union([
  z.strictObject({
    sourceAssetId: textValue().min(1).refine((value) => new TextEncoder().encode(value).length <= OBSERVATION_SOURCE_ASSET_ID_MAX_BYTES),
    hints: assetHints.optional(),
  }),
  z.strictObject({ assetId: z.guid(), hints: assetHints.optional() }),
]);

const scope = textValue().max(OBSERVATION_TEXT_MAX_LENGTH);

interface TestsSent {
  techniques?: ReadonlyArray<string>,
  function?: string | null,
  defenceFamily?: string | null,
}

const namesWhatItTests = (tests: TestsSent | undefined): boolean =>
  (tests?.techniques?.length ?? 0) > 0 || (tests?.function ?? null) !== null || (tests?.defenceFamily ?? null) !== null;

const fileKind = (
  kind: (typeof OBSERVATION_KIND_VALUES)[number],
  tests: TestsSent | undefined,
): FindingDefinitionKind => {
  if (kind !== 'expectation') {
    return kind;
  }
  return namesWhatItTests(tests) ? 'attack_simulation' : 'compliance_check';
};

/**
 * A field the schema does not know is refused at every level, so a field that exists for one source
 * cannot slip in.
 */
export const observationMessageSchema = z.strictObject({
  version: textValue().max(16),
  id: textValue().min(1).max(OBSERVATION_TEXT_MAX_LENGTH),
  observedAt: z.union([z.date(), z.iso.datetime({ offset: true }).transform((value) => new Date(value))]).nullable().optional(),
  status: z.enum(OBSERVATION_STATUS_VALUES).default('open'),
  asset: observedAsset,
  kind: z.enum(OBSERVATION_KIND_VALUES),
  subSource: z.string().max(64).regex(/^[a-z0-9._-]+$/).nullable().optional(),
  subject: z.strictObject({
    code: text(MISCONFIGURATION_DETAIL_MAX_LENGTH),
    name: text(MISCONFIGURATION_DETAIL_MAX_LENGTH),
    description: text(FINDING_DEFINITION_DESCRIPTION_MAX_LENGTH),
    cwe: z.array(cweId).max(REPORTED_CWE_IDS_MAX).nullable().optional(),
  }),
  result: z.enum(OBSERVATION_RESULT_VALUES).nullable().optional(),
  tests: z.strictObject({
    techniques: z.array(techniqueId).max(LIST_MAX_LENGTH).optional(),
    function: z.enum(EXPECTATION_FUNCTION_VALUES).nullable().optional(),
    defenceFamily: text(OBSERVATION_DEFENCE_FAMILY_MAX_LENGTH),
  }).optional(),
  effects: z.strictObject({
    degrades: z.array(z.strictObject({
      control: controlId,
      function: z.enum(CATALOGUE_EDGE_FUNCTIONS).nullable().optional(),
      technique: techniqueId.nullable().optional(),
    }).refine((cell) => (cell.technique ?? null) === null || (cell.function ?? null) !== null)).max(LIST_MAX_LENGTH).optional(),
    techniques: z.array(z.strictObject({ id: techniqueId, role: z.enum(TECHNIQUE_ROLE_VALUES) })).max(LIST_MAX_LENGTH).optional(),
    /**
     * The reach of a test, and the shape `degrades` replaces: a control's `techniques` are read as the
     * cells it lists, so a sender of that shape is not broken.
     */
    controls: z.array(z.strictObject({
      id: controlId,
      techniques: z.array(z.strictObject({ id: techniqueId, function: z.enum(CATALOGUE_EDGE_FUNCTIONS) })).max(LIST_MAX_LENGTH).optional(),
      measures: z.strictObject({ reach: z.number().min(0).max(1) }).optional(),
    })).max(LIST_MAX_LENGTH).optional(),
  }).optional(),
  scope: scope.optional(),
  location: z.strictObject({
    port: z.number().nullable().optional(),
    protocol: textValue().nullable().optional(),
    path: textValue().nullable().optional(),
    url: textValue().nullable().optional(),
  }).optional(),
  provenance: z.strictObject({
    scenario: text(),
    inject: text(),
    injectorContract: text(),
    run: text(),
    runName: text(),
    product: text(),
    link: text(),
  }).optional(),
  severity: z.strictObject({
    level: z.enum(OBSERVATION_SEVERITY_LEVELS).nullable().optional(),
    reported: text(OBSERVATION_SHORT_TEXT_MAX_LENGTH),
    cvss: z.number().min(0).max(OBSERVATION_CVSS_MAX).nullable().optional(),
  }).optional(),
  software: z.array(z.strictObject({ vendor: softwareText.nullable().default(null), name: softwareText, version: softwareText })).max(OBSERVATION_SOFTWARE_MAX).optional(),
  versions: z.strictObject({
    installed: text(OBSERVATION_VERSION_MAX_LENGTH),
    fixed: text(OBSERVATION_VERSION_MAX_LENGTH),
    fixAvailable: z.boolean().nullable().optional(),
    read: z.boolean().optional(),
  }).optional(),
  evidence: text(),
  remediation: text(),
  tags: z.array(textValue().min(1).max(LIST_MAX_LENGTH)).max(LIST_MAX_LENGTH).optional(),
}).transform(({ kind, ...message }) => ({ ...message, kind: fileKind(kind, message.tests) }));

/**
 * What one source says about one observation, as it sends it. The tenant, the source and its
 * registration come from whoever authenticated the call, never from the message.
 */
export type ObservationMessage = z.input<typeof observationMessageSchema>;

export type ValidObservationMessage = z.output<typeof observationMessageSchema>;

export type ObservationLocation = NonNullable<ValidObservationMessage['location']>;

/**
 * The closing a source that does not send its own sends instead: this is everything it sees in this
 * scope of this asset, so what it holds open there and has not sent since `asOf` is closed.
 */
export const observationClosingSchema = z.strictObject({
  asset: observedAsset,
  scope: scope.default(''),
  asOf: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
});

export type ValidObservationClosing = z.output<typeof observationClosingSchema>;

/** Whether a sent item is meant as a closing, which `asOf` alone marks. */
export const isObservationClosing = (input: unknown): boolean => typeof input === 'object' && input !== null && Object.hasOwn(input, 'asOf');

export const OBSERVATION_STATUSES_BY_KIND: Readonly<Record<FindingDefinitionKind, ReadonlyArray<ObservationStatus>>> = {
  vulnerability: ['open', 'fixed', 'withdrawn', 'not_reported'],
  misconfiguration: ['open', 'fixed', 'withdrawn', 'not_reported'],
  attack_simulation: ['open', 'retired'],
  compliance_check: ['open', 'retired'],
};

export const isClosingStatus = (status: ObservationStatus): boolean => status !== 'open';

export type ObservationRefusal =
  | 'invalid_message'
  | 'unknown_version'
  | 'result_not_allowed'
  | 'result_missing'
  | 'status_not_allowed'
  | 'subject_missing'
  | 'subject_not_cve'
  | 'location_invalid'
  | 'tests_contradict_kind'
  | 'moved_asset'
  | 'closing_not_allowed';

/** Why a message's hints named no asset when they named some: too many, or too weak to name one alone. */
export type AssetUnknownDetail = 'several_assets_match' | 'hints_too_weak';

export type ObservationIgnoredReason = 'older' | 'never_opened' | 'already_closed';

/** An accepted message whose `tests` differ from those its definition holds: the definition keeps its own. */
type ObservationAcceptedNote = 'tests_differ';

/**
 * The ids of a message's `effects` written nowhere: a control or layer the catalogue does not hold,
 * with the cells under it, and a technique ATT&CK does not hold.
 */
export interface IgnoredEffects {
  controls: Array<string>,
  techniques: Array<string>,
}

export type ObservationAnswer =
  | { outcome: 'accepted', note?: ObservationAcceptedNote, ignoredEffects?: IgnoredEffects }
  | { outcome: 'ignored', reason: ObservationIgnoredReason }
  | { outcome: 'refused', reason: ObservationRefusal }
  | { outcome: 'asset_unknown', detail?: AssetUnknownDetail };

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

/** The rules between fields the schema does not say: why a well-formed message is refused, or null. */
export const validateObservationMessage = (message: ValidObservationMessage): ObservationRefusal | null => {
  if (message.version !== OBSERVATION_MESSAGE_VERSION) {
    return 'unknown_version';
  }
  const hasResult = message.result !== undefined && message.result !== null;
  const test = isTestFindingKind(message.kind);
  if (test ? !hasResult : hasResult) {
    return test ? 'result_missing' : 'result_not_allowed';
  }
  if (!OBSERVATION_STATUSES_BY_KIND[message.kind].includes(message.status)) {
    return 'status_not_allowed';
  }
  if (test && namesWhatItTests(message.tests) !== (message.kind === 'attack_simulation')) {
    return 'tests_contradict_kind';
  }
  if (isBlank(message.subject.code) && isBlank(message.subject.name)) {
    return 'subject_missing';
  }
  if (message.kind === 'vulnerability' && !CVE_CODE.test(message.subject.code?.trim().toUpperCase() ?? '')) {
    return 'subject_not_cve';
  }
  if (!locationIsValid(message.location)) {
    return 'location_invalid';
  }
  return null;
};

export const parseObservationMessage = (input: unknown): { message: ValidObservationMessage } | { refusal: ObservationRefusal } => {
  const parsed = observationMessageSchema.safeParse(input);
  if (!parsed.success) {
    return { refusal: 'invalid_message' };
  }
  const refusal = validateObservationMessage(parsed.data);
  return refusal === null ? { message: parsed.data } : { refusal };
};

/**
 * Adds to `tally` the messages that were not accepted as sent, by outcome and reason
 * (`refused:subject_missing`, `accepted:tests_differ`, `accepted:effects_ignored`), so a sender can
 * report them once per run without naming what they carried.
 */
export const tallyUnapplied = (tally: Map<string, number>, answers: ReadonlyArray<{ answer: ObservationAnswer }>): Map<string, number> => {
  for (const { answer } of answers) {
    const keys = answer.outcome === 'accepted'
      ? [answer.note && `accepted:${answer.note}`, answer.ignoredEffects && 'accepted:effects_ignored']
      : ['reason' in answer ? `${answer.outcome}:${answer.reason}` : answer.outcome];
    for (const key of keys) {
      if (key) {
        tally.set(key, (tally.get(key) ?? 0) + 1);
      }
    }
  }
  return tally;
};
