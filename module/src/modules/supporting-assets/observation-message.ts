import { z } from 'zod';
import type { ExpectationFunction, FindingDefinitionKind, ObservationStatus } from './constants';
import { CATALOGUE_EDGE_FUNCTIONS } from '../controls/capability/constants';
import { SECURITY_PLATFORM_FAMILY_CONTROLS } from '../controls/capability/data/security-platform-families';
import {
  EXPECTATION_FUNCTION_VALUES,
  FINDING_DEFINITION_DESCRIPTION_MAX_LENGTH,
  isTestFindingKind,
  MISCONFIGURATION_DETAIL_MAX_LENGTH,
  OBSERVATION_CVSS_MAX,
  OBSERVATION_KIND_VALUES,
  OBSERVATION_METADATA_LABEL_MAX_LENGTH,
  OBSERVATION_METADATA_MAX,
  OBSERVATION_METADATA_TYPES,
  OBSERVATION_RESULT_VALUES,
  OBSERVATION_SEVERITY_LEVELS,
  OBSERVATION_SOURCE_ASSET_ID_MAX_BYTES,
  OBSERVATION_STATUS_VALUES,
  REPORTED_CWE_IDS_MAX,
  TECHNIQUE_ROLE_VALUES,
} from './constants';
import { metadataIsValid } from './observation-metadata';

export const OBSERVATION_MESSAGE_VERSION = '1.0';

const CVE_CODE = /^CVE-\d{4}-\d+$/;

export const OBSERVATION_TEXT_MAX_LENGTH = 2048;
export const OBSERVATION_SHORT_TEXT_MAX_LENGTH = 64;
export const OBSERVATION_CAMPAIGN_ID_MAX_LENGTH = 256;
export const OBSERVATION_DEFENCE_FAMILY_MAX_LENGTH = 256;
export const OBSERVATION_STANDARD_TEXT_MAX_LENGTH = 256;
export const OBSERVATION_VERSION_MAX_LENGTH = 256;
export const OBSERVATION_SOFTWARE_MAX = 256;
export const OBSERVATION_SOFTWARE_TEXT_MAX_LENGTH = 512;
export const OBSERVATION_CWE_ID = /^CWE-\d{1,12}$/;
export const OBSERVATION_TECHNIQUE_ID = /^T\d{4}(\.\d{3})?$/;
export const OBSERVATION_PROCEDURE_ID_MAX_LENGTH = 256;
export const OBSERVATION_PROCEDURE_NAME_MAX_LENGTH = 512;
/** A procedure's id names its tool first (`openaev:7ae7102c`), so two tools' ids never meet. */
const PROCEDURE_ID = /^[a-z0-9._-]+:\S+$/;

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
  function?: ExpectationFunction | null,
  defenceFamily?: string | null,
}

/**
 * The cell an attack tests: a control, then a function and a technique, a technique needing its
 * function. The control may be missing, and the test then counts nowhere until a rule files it.
 */
export interface AttackCell {
  control: string | null,
  function: ExpectationFunction | null,
  technique: string | null,
  /** The precise way the technique was played: the tool's id, prefixed by the tool, and its name. */
  procedure: { id: string, name: string } | null,
}

interface CellSent {
  control?: string | null,
  function?: ExpectationFunction | null,
  technique?: string | null,
  procedure?: { id: string, name: string } | null,
}

const namesWhatItTests = (tests: TestsSent | undefined): boolean =>
  (tests?.techniques?.length ?? 0) > 0 || (tests?.function ?? null) !== null || (tests?.defenceFamily ?? null) !== null;

const namesACell = (test: CellSent | undefined): boolean =>
  (test?.control ?? null) !== null || (test?.function ?? null) !== null || (test?.technique ?? null) !== null;

/**
 * The cell a message tests. `tests` is the shape `test` replaces: its first technique, its function,
 * and the first control the family table gives its defence family.
 */
const cellOf = (test: CellSent | undefined, tests: TestsSent | undefined): AttackCell | null => {
  if (namesACell(test)) {
    return { control: test?.control ?? null, function: test?.function ?? null, technique: test?.technique ?? null, procedure: test?.procedure ? { id: test.procedure.id, name: test.procedure.name.trim() } : null };
  }
  if (!namesWhatItTests(tests)) {
    return null;
  }
  const family = tests?.defenceFamily ?? null;
  const [control] = family !== null && Object.hasOwn(SECURITY_PLATFORM_FAMILY_CONTROLS, family) ? SECURITY_PLATFORM_FAMILY_CONTROLS[family] ?? [] : [];
  const fn = tests?.function ?? null;
  return { control: control ?? null, function: fn, technique: fn === null ? null : tests?.techniques?.[0] ?? null, procedure: null };
};

const fileKind = (
  kind: (typeof OBSERVATION_KIND_VALUES)[number],
  test: AttackCell | null,
): FindingDefinitionKind => {
  if (kind !== 'expectation') {
    return kind;
  }
  return test !== null ? 'attack_simulation' : 'compliance_check';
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
  // An attack is named after its cell, so it may send none.
  subject: z.strictObject({
    code: text(MISCONFIGURATION_DETAIL_MAX_LENGTH),
    name: text(MISCONFIGURATION_DETAIL_MAX_LENGTH),
    description: text(FINDING_DEFINITION_DESCRIPTION_MAX_LENGTH),
    cwe: z.array(cweId).max(REPORTED_CWE_IDS_MAX).nullable().optional(),
  }).default({}),
  result: z.enum(OBSERVATION_RESULT_VALUES).nullable().optional(),
  test: z.strictObject({
    control: controlId.nullable().optional(),
    function: z.enum(EXPECTATION_FUNCTION_VALUES).nullable().optional(),
    technique: techniqueId.nullable().optional(),
    procedure: z.strictObject({
      id: textValue().max(OBSERVATION_PROCEDURE_ID_MAX_LENGTH).regex(PROCEDURE_ID),
      name: textValue().min(1).max(OBSERVATION_PROCEDURE_NAME_MAX_LENGTH).refine((name) => name.trim() !== ''),
    }).nullable().optional(),
  }).refine((cell) => ((cell.technique ?? null) === null || (cell.function ?? null) !== null)
    && ((cell.procedure ?? null) === null || (cell.technique ?? null) !== null)).nullable().optional(),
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
     * The shape `degrades` and `compliance.controls` replace: a control's `techniques` are read as the
     * cells it lists and its `measures` as a control the check checks, so a sender of that shape is not
     * broken.
     */
    controls: z.array(z.strictObject({
      id: controlId,
      techniques: z.array(z.strictObject({ id: techniqueId, function: z.enum(CATALOGUE_EDGE_FUNCTIONS) })).max(LIST_MAX_LENGTH).optional(),
      measures: z.strictObject({ reach: z.number().min(0).max(1) }).optional(),
    })).max(LIST_MAX_LENGTH).optional(),
  }).optional(),
  compliance: z.strictObject({
    controls: z.array(z.strictObject({
      control: controlId,
      reach: z.number().min(0).max(1).nullable().optional(),
    })).max(LIST_MAX_LENGTH).optional(),
    standards: z.array(z.strictObject({
      name: textValue().min(1).max(OBSERVATION_STANDARD_TEXT_MAX_LENGTH),
      id: textValue().min(1).max(OBSERVATION_STANDARD_TEXT_MAX_LENGTH),
      version: text(OBSERVATION_STANDARD_TEXT_MAX_LENGTH),
    })).max(LIST_MAX_LENGTH).optional(),
  }).optional(),
  scope: scope.optional(),
  metadata: z.array(z.strictObject({
    label: textValue().min(1).max(OBSERVATION_METADATA_LABEL_MAX_LENGTH),
    value: z.union([textValue(), z.number(), z.boolean()]),
    type: z.enum(OBSERVATION_METADATA_TYPES),
  })).max(OBSERVATION_METADATA_MAX).nullable().optional(),
  provenance: z.strictObject({
    campaign: z.strictObject({
      id: textValue().min(1).max(OBSERVATION_CAMPAIGN_ID_MAX_LENGTH),
      name: text(),
    }).nullable().optional(),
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
})
  .refine((message) => !(namesACell(message.test ?? undefined) && namesWhatItTests(message.tests)))
  .transform(({ kind, test, tests, ...message }) => {
    const cell = cellOf(test ?? undefined, tests);
    return { ...message, test: cell, kind: fileKind(kind, cell) };
  });

/**
 * What one source says about one observation, as it sends it. The tenant, the source and its
 * registration come from whoever authenticated the call, never from the message.
 */
export type ObservationMessage = z.input<typeof observationMessageSchema>;

export type ValidObservationMessage = z.output<typeof observationMessageSchema>;

export type ObservationMetadataEntry = NonNullable<ValidObservationMessage['metadata']>[number];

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
  | 'metadata_invalid'
  | 'tests_contradict_kind'
  | 'moved_asset'
  | 'closing_not_allowed';

/** Why a message's hints named no asset when they named some: too many, or too weak to name one alone. */
export type AssetUnknownDetail = 'several_assets_match' | 'hints_too_weak';

export type ObservationIgnoredReason = 'older' | 'never_opened' | 'already_closed';

/**
 * `tests_differ`: an accepted message whose `tests` differ from those its definition holds, the
 * definition keeping its own. `no_control`: an attack naming no control the catalogue holds, which
 * counts nowhere until a rule files it.
 */
type ObservationAcceptedNote = 'tests_differ' | 'no_control';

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

/** Whether a cell names something to recognize its test by: a control, or a technique. */
const namesTestedCell = (cell: AttackCell | null): boolean => cell !== null && (cell.control !== null || cell.technique !== null);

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
  if (test && (message.kind === 'attack_simulation' ? !namesTestedCell(message.test) : message.test !== null)) {
    return 'tests_contradict_kind';
  }
  if (message.compliance !== undefined && message.kind !== 'compliance_check') {
    return 'invalid_message';
  }
  if (message.kind === 'compliance_check'
    ? isBlank(message.subject.name)
    : message.kind !== 'attack_simulation' && isBlank(message.subject.code) && isBlank(message.subject.name)) {
    return 'subject_missing';
  }
  if (message.kind === 'vulnerability' && !CVE_CODE.test(message.subject.code?.trim().toUpperCase() ?? '')) {
    return 'subject_not_cve';
  }
  if (!metadataIsValid(message.metadata ?? [])) {
    return 'metadata_invalid';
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
