import type { ExpectationFunction, ExpectationType, MisconfigurationCheck, MisconfigurationKind, ObservationSource } from './constants';
import type { ValidObservationMessage } from './observation-message';
import { RESERVED_FINDING_SOURCE_TYPES, TESTED_MISCONFIGURATION_CHECK, UNRECOGNISED_LINE_KIND } from './constants';
import { foldedCheckName } from './finding-definition';

/** The columns a finding is keyed by, read from the message that observes it. */
export interface FindingColumns {
  cveId: string | null,
  mitreTechniqueId: string | null,
  expectationType: ExpectationType | null,
  /**
   * The defence a test ran against: the external id of its cell's control, empty when the catalogue
   * holds none, so the test reaches only the controls a rule files it under.
   */
  securityPlatformType: string | null,
  sourceScenarioId: string | null,
  misconfigurationCheck: MisconfigurationCheck | null,
  misconfigurationKind: MisconfigurationKind | null,
  misconfigurationDetail: string | null,
  attackCapabilityId: string | null,
  attackFunction: ExpectationFunction | null,
  attackTechnique: string | null,
  attackProcedureId: string | null,
  checkName: string | null,
}

/**
 * OpenCRQ's rows for what messages name by their published code: a CVE id, an ATT&CK technique id,
 * a control's external id.
 */
export interface MessageReferences {
  cveIds: ReadonlyMap<string, string>,
  techniqueIds: ReadonlyMap<string, string>,
  capabilityIds: ReadonlyMap<string, string>,
}

/** The check whose defects a source's weaknesses are filed as, for a source that reports weaknesses. */
const WEAKNESS_CHECK_BY_SOURCE: Partial<Record<ObservationSource, { check: MisconfigurationCheck, kind: MisconfigurationKind }>> = {
  openaev: { check: 'openaev-weakness', kind: 'openaev_weakness' },
  xtm_one: { check: 'xtm-one-weakness', kind: 'xtm_one_weakness' },
};

const TESTED_FUNCTIONS: Readonly<Record<'prevent' | 'detect', ExpectationType>> = { prevent: 'prevention', detect: 'detection' };

const none: FindingColumns = {
  cveId: null,
  mitreTechniqueId: null,
  expectationType: null,
  securityPlatformType: null,
  sourceScenarioId: null,
  misconfigurationCheck: null,
  misconfigurationKind: null,
  misconfigurationDetail: null,
  attackCapabilityId: null,
  attackFunction: null,
  attackTechnique: null,
  attackProcedureId: null,
  checkName: null,
};

/** What an attack's cell keys its finding by: null when it names a technique ATT&CK does not hold, or neither a technique nor a known control. */
const attackColumnsOf = (message: ValidObservationMessage, references: MessageReferences): FindingColumns | null => {
  const cell = message.test;
  if (cell === null) {
    return null;
  }
  const mitreTechniqueId = cell.technique === null ? null : references.techniqueIds.get(cell.technique);
  const attackCapabilityId = cell.control === null ? null : references.capabilityIds.get(cell.control) ?? null;
  if (mitreTechniqueId === undefined || (mitreTechniqueId === null && attackCapabilityId === null)) {
    return null;
  }
  return {
    ...none,
    mitreTechniqueId,
    // The technique readers key a test by its technique and function, so a cell naming no technique keeps its function to itself.
    expectationType: mitreTechniqueId === null || cell.function === null ? null : TESTED_FUNCTIONS[cell.function],
    securityPlatformType: attackCapabilityId === null ? '' : cell.control,
    sourceScenarioId: message.provenance?.campaign?.id ?? null,
    attackCapabilityId,
    attackFunction: cell.function,
    attackTechnique: cell.technique,
    attackProcedureId: cell.procedure?.id ?? null,
  };
};

/** The techniques and controls a batch's attacks name, to resolve in one read each. */
export const attackReferenceIdsOf = (messages: ReadonlyArray<ValidObservationMessage>): { techniques: Array<string>, controls: Array<string> } => ({
  techniques: [...new Set(messages.flatMap((message) => (message.test?.technique ? [message.test.technique] : [])))],
  controls: [...new Set(messages.flatMap((message) => (message.test?.control ? [message.test.control] : [])))],
});

/**
 * The finding a message observes, from its kind, its sub-source and its subject: a CVE by its id, a
 * compliance check by its name whatever its source, the line OpenAEV's `tls-pqc` check does not
 * recognise, a weakness by its name under the check of its source, an external connector's by its code
 * else its name, an attack by its cell, with the campaign it was first played in. Null when the message
 * names nothing the tenant holds or the source can file.
 */
export const findingColumnsOf = (source: ObservationSource, message: ValidObservationMessage, references: MessageReferences): FindingColumns | null => {
  if (message.kind === 'attack_simulation') {
    return attackColumnsOf(message, references);
  }
  if (message.kind === 'vulnerability') {
    const cveId = references.cveIds.get(message.subject.code?.trim() ?? '');
    return cveId === undefined ? null : { ...none, cveId };
  }
  if (message.kind === 'compliance_check') {
    const checkName = foldedCheckName(message.subject.name);
    return checkName === null ? null : { ...none, checkName };
  }
  if (source === 'openaev' && message.subSource === TESTED_MISCONFIGURATION_CHECK) {
    return message.kind === 'misconfiguration' && message.subject.code?.trim() === UNRECOGNISED_LINE_KIND
      ? { ...none, misconfigurationCheck: TESTED_MISCONFIGURATION_CHECK, misconfigurationKind: UNRECOGNISED_LINE_KIND }
      : null;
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
  return null;
};
