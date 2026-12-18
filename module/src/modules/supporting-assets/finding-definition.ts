import type { ExpectationFunction, FindingDefinitionKind } from './constants';
import type { AttackCell, ValidObservationMessage } from './observation-message';

const ASCII_SPACE_RUNS = /[\t\n\v\f\r ]+/g;
const ASCII_EDGE_SPACES = /^[\t\n\v\f\r ]+|[\t\n\v\f\r ]+$/g;

/**
 * What a definition is filed under: its code trimmed, or its name with runs of whitespace collapsed,
 * trimmed and lower-cased; null when both are blank. Whitespace and case are folded on ASCII only, so
 * the result depends on no locale: `finding_definition_identifier` in the database folds the same
 * characters, and the two must agree.
 */
export const findingDefinitionIdentifier = (code: string | null | undefined, name: string | null | undefined): string | null => {
  const trimmedCode = code?.replace(ASCII_EDGE_SPACES, '') ?? '';
  if (trimmedCode !== '') {
    return trimmedCode;
  }
  const folded = (name ?? '').replace(ASCII_SPACE_RUNS, ' ').replace(ASCII_EDGE_SPACES, '').replace(/[A-Z]/g, (letter) => letter.toLowerCase());
  return folded === '' ? null : folded;
};

export interface FiledDefinition {
  id: string,
  kind: FindingDefinitionKind,
  identifier: string,
  code: string | null,
  name: string,
  description: string | null,
  testsTechniques: Array<string> | null,
  testsFunction: ExpectationFunction | null,
  testsFamily: string | null,
  attackCapabilityId: string | null,
  attackFunction: ExpectationFunction | null,
  attackTechnique: string | null,
  attackProcedureId: string | null,
  attackProcedureName: string | null,
}

export type DefinitionTests = Pick<FiledDefinition, 'testsTechniques' | 'testsFunction' | 'testsFamily'>;

/** A check's name as its definition files it, which its findings carry as their `check_name`. */
export const foldedCheckName = (name: string | null | undefined): string | null => findingDefinitionIdentifier(null, name);

const messageCode = (message: ValidObservationMessage): string | null => {
  const rawCode = message.subject.code?.replace(ASCII_EDGE_SPACES, '') || null;
  return message.kind === 'vulnerability' ? rawCode?.toUpperCase() ?? null : rawCode;
};

/** A compliance check is filed under its name alone, its code a label; any other kind under its code, else its name. */
/**
 * What an attack's definition is filed under: the levels of its cell down to the last it names, the
 * control left empty when it names none (`EDR:prevent:T1003.001:openaev:7ae7102c`, `:prevent:T1003`, `SAT`).
 */
export const attackCellIdentifier = (cell: AttackCell): string =>
  [cell.control ?? '', cell.function, cell.technique, cell.procedure?.id ?? null].filter((level, index) => index === 0 || level !== null).join(':');

/** The name an attack is shown by: its procedure's, else its technique's, else its control and function. */
const attackName = (cell: AttackCell, techniqueNames: ReadonlyMap<string, string>): string => {
  if (cell.procedure !== null) {
    return cell.procedure.name;
  }
  const technique = cell.technique === null ? undefined : techniqueNames.get(cell.technique) ?? cell.technique;
  return technique ?? [cell.control, cell.function].filter((level) => level !== null).join(' ');
};

const identifierOf = (message: ValidObservationMessage, code: string | null): string | null => {
  if (message.kind === 'attack_simulation' && message.test !== null) {
    return attackCellIdentifier(message.test);
  }
  return message.kind === 'compliance_check' ? foldedCheckName(message.subject.name) : findingDefinitionIdentifier(code, message.subject.name);
};

/**
 * What a mapping rule's condition reads on a message, as the definition this message alone would
 * file: the definition already on file may hold another name, sent first.
 */
export const mappingSubjectOfMessage = (message: ValidObservationMessage): MappingSubject => {
  const code = message.kind === 'attack_simulation' ? null : messageCode(message);
  const identifier = identifierOf(message, code);
  return {
    kind: message.kind,
    identifier,
    code: code ?? identifier,
    name: message.kind === 'attack_simulation' ? identifier : message.subject.name?.trim() || code || identifier,
    testsFamily: null,
    testsFunction: message.test?.function ?? null,
    subSource: message.subSource ?? null,
  };
};

export interface MappingSubject {
  kind: FindingDefinitionKind,
  identifier: string | null,
  /** What a rule's code condition reads: the code, else the identifier, as the definition's code column then its identifier hold it. */
  code: string | null,
  name: string | null,
  testsFamily: string | null,
  testsFunction: ExpectationFunction | null,
  subSource: string | null,
}

/**
 * The definition a message files its finding under, whatever the source: its kind and its code, or its
 * folded name, a compliance check its folded name alone. A vulnerability's definition takes the id of
 * its CVE row, any other the finding's own.
 */
export const findingDefinitionOfMessage = (
  message: ValidObservationMessage,
  finding: { id: string, cveId: string | null, attackCapabilityId?: string | null },
  techniqueNames: ReadonlyMap<string, string> = new Map(),
): FiledDefinition | null => {
  const cell = message.kind === 'attack_simulation' ? message.test : null;
  const code = cell === null ? messageCode(message) : null;
  const identifier = identifierOf(message, code);
  const id = message.kind === 'vulnerability' ? finding.cveId : finding.id;
  if (identifier === null || id === null) {
    return null;
  }
  return {
    id,
    kind: message.kind,
    identifier,
    code,
    name: cell === null ? message.subject.name?.trim() || code || identifier : attackName(cell, techniqueNames),
    description: message.subject.description ?? null,
    testsTechniques: cell?.technique ? [cell.technique] : null,
    testsFunction: cell?.function ?? null,
    testsFamily: null,
    attackCapabilityId: cell === null ? null : finding.attackCapabilityId ?? null,
    attackFunction: cell?.function ?? null,
    attackTechnique: cell?.technique ?? null,
    attackProcedureId: cell?.procedure?.id ?? null,
    attackProcedureName: cell?.procedure?.name ?? null,
  };
};

export const definitionTestsDiffer = (held: DefinitionTests, sent: DefinitionTests): boolean =>
  held.testsFunction !== sent.testsFunction
  || held.testsFamily !== sent.testsFamily
  || (held.testsTechniques ?? []).join(',') !== (sent.testsTechniques ?? []).join(',');
