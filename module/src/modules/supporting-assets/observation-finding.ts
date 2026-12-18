import type { ExpectationType, MisconfigurationCheck, MisconfigurationKind, ObservationSource, TlsPqcCheckKind } from './constants';
import type { ValidObservationMessage } from './observation-message';
import { RESERVED_FINDING_SOURCE_TYPES, TESTED_MISCONFIGURATION_CHECK, TLS_PQC_CHECK_CODES, TLS_PQC_CHECK_KINDS, UNRECOGNISED_LINE_KIND } from './constants';

/** The columns a finding is keyed by, read from the message that observes it. */
export interface FindingColumns {
  cveId: string | null,
  mitreTechniqueId: string | null,
  expectationType: ExpectationType | null,
  securityPlatformType: string | null,
  sourceScenarioId: string | null,
  misconfigurationCheck: MisconfigurationCheck | null,
  misconfigurationKind: MisconfigurationKind | null,
  misconfigurationPort: number | null,
  misconfigurationDetail: string | null,
}

/** OpenCRQ's rows for what messages name by their published code: a CVE id, an ATT&CK technique id. */
export interface MessageReferences {
  cveIds: ReadonlyMap<string, string>,
  techniqueIds: ReadonlyMap<string, string>,
}

/** The check whose defects a source's weaknesses are filed as, for a source that reports weaknesses. */
const WEAKNESS_CHECK_BY_SOURCE: Partial<Record<ObservationSource, { check: MisconfigurationCheck, kind: MisconfigurationKind }>> = {
  openaev: { check: 'openaev-weakness', kind: 'openaev_weakness' },
  xtm_one: { check: 'xtm-one-weakness', kind: 'xtm_one_weakness' },
};

const TESTED_FUNCTIONS: Readonly<Record<'prevent' | 'detect', ExpectationType>> = { prevent: 'prevention', detect: 'detection' };

const TLS_PQC_KIND_BY_CODE = new Map<string, TlsPqcCheckKind>(TLS_PQC_CHECK_KINDS.map((kind) => [TLS_PQC_CHECK_CODES[kind], kind]));

const none: FindingColumns = {
  cveId: null,
  mitreTechniqueId: null,
  expectationType: null,
  securityPlatformType: null,
  sourceScenarioId: null,
  misconfigurationCheck: null,
  misconfigurationKind: null,
  misconfigurationPort: null,
  misconfigurationDetail: null,
};

const tlsPqcKindOf = (message: ValidObservationMessage): MisconfigurationKind | undefined => {
  const code = message.subject.code?.trim() ?? '';
  if (message.kind === 'misconfiguration') {
    return code === UNRECOGNISED_LINE_KIND ? UNRECOGNISED_LINE_KIND : undefined;
  }
  return message.kind === 'compliance_check' ? TLS_PQC_KIND_BY_CODE.get(code) : undefined;
};

/**
 * The finding a message observes, from its kind, its sub-source and its subject: a CVE by its id, an
 * OpenAEV `tls-pqc` check by its code on the port of its location, a weakness by its name under the
 * check of its source, an external connector's by its code else its name, a technique a defence was tested on by the technique, the function and the
 * defence family it tests, with the campaign it was played in. Null when the message names nothing the
 * tenant holds or the source can file.
 */
export const findingColumnsOf = (source: ObservationSource, message: ValidObservationMessage, references: MessageReferences): FindingColumns | null => {
  if (message.kind === 'vulnerability') {
    const cveId = references.cveIds.get(message.subject.code?.trim() ?? '');
    return cveId === undefined ? null : { ...none, cveId };
  }
  if (source === 'openaev' && message.subSource === TESTED_MISCONFIGURATION_CHECK) {
    const kind = tlsPqcKindOf(message);
    return kind === undefined
      ? null
      : { ...none, misconfigurationCheck: TESTED_MISCONFIGURATION_CHECK, misconfigurationKind: kind, misconfigurationPort: message.location?.port ?? null };
  }
  if (message.kind === 'misconfiguration') {
    const weakness = WEAKNESS_CHECK_BY_SOURCE[source];
    if (weakness === undefined && !RESERVED_FINDING_SOURCE_TYPES.includes(source)) {
      // Keyed as its definition is, so two connectors naming one code in their own words make one finding.
      const detail = message.subject.code?.trim() || message.subject.name?.trim();
      return detail ? { ...none, misconfigurationCheck: 'outside-weakness', misconfigurationKind: 'outside_weakness', misconfigurationDetail: detail } : null;
    }
    const detail = message.subject.name?.trim();
    return weakness === undefined || !detail ? null : { ...none, misconfigurationCheck: weakness.check, misconfigurationKind: weakness.kind, misconfigurationDetail: detail };
  }
  const [technique] = message.tests?.techniques ?? [];
  const mitreTechniqueId = technique === undefined ? undefined : references.techniqueIds.get(technique);
  const tested = message.tests?.function;
  if (mitreTechniqueId === undefined || tested === undefined || tested === null) {
    return null;
  }
  return {
    ...none,
    mitreTechniqueId,
    expectationType: TESTED_FUNCTIONS[tested],
    securityPlatformType: message.tests?.defenceFamily ?? null,
    sourceScenarioId: message.provenance?.campaign?.id ?? null,
  };
};
