import type { ExpectationFunction, FindingDefinitionKind } from './constants';
import type { ValidObservationMessage } from './observation-message';
import { isTestFindingKind } from './constants';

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
}

export type DefinitionTests = Pick<FiledDefinition, 'testsTechniques' | 'testsFunction' | 'testsFamily'>;

const messageCode = (message: ValidObservationMessage): string | null => {
  const rawCode = message.subject.code?.replace(ASCII_EDGE_SPACES, '') || null;
  return message.kind === 'vulnerability' ? rawCode?.toUpperCase() ?? null : rawCode;
};

/**
 * What a mapping rule's condition reads on a message, as the definition this message alone would
 * file: the definition already on file may hold another name, sent first.
 */
export const mappingSubjectOfMessage = (message: ValidObservationMessage): MappingSubject => {
  const code = messageCode(message);
  const identifier = findingDefinitionIdentifier(code, message.subject.name);
  const tests = isTestFindingKind(message.kind) ? message.tests : undefined;
  return {
    kind: message.kind,
    identifier,
    name: message.subject.name?.trim() || code || identifier,
    testsFamily: tests?.defenceFamily ?? null,
    testsFunction: tests?.function ?? null,
    subSource: message.subSource ?? null,
  };
};

export interface MappingSubject {
  kind: FindingDefinitionKind,
  identifier: string | null,
  name: string | null,
  testsFamily: string | null,
  testsFunction: ExpectationFunction | null,
  subSource: string | null,
}

/**
 * The definition a message files its finding under: its kind and its code, or its folded name, whatever
 * the source. A vulnerability's definition takes the id of its CVE row, any other the finding's own.
 */
export const findingDefinitionOfMessage = (
  message: ValidObservationMessage,
  finding: { id: string, cveId: string | null },
): FiledDefinition | null => {
  const code = messageCode(message);
  const identifier = findingDefinitionIdentifier(code, message.subject.name);
  const id = message.kind === 'vulnerability' ? finding.cveId : finding.id;
  if (identifier === null || id === null) {
    return null;
  }
  const tests = isTestFindingKind(message.kind) ? message.tests : undefined;
  return {
    id,
    kind: message.kind,
    identifier,
    code,
    name: message.subject.name?.trim() || code || identifier,
    description: message.subject.description ?? null,
    testsTechniques: tests?.techniques?.length ? [...tests.techniques] : null,
    testsFunction: tests?.function ?? null,
    testsFamily: tests?.defenceFamily ?? null,
  };
};

export const definitionTestsDiffer = (held: DefinitionTests, sent: DefinitionTests): boolean =>
  held.testsFunction !== sent.testsFunction
  || held.testsFamily !== sent.testsFamily
  || (held.testsTechniques ?? []).join(',') !== (sent.testsTechniques ?? []).join(',');
