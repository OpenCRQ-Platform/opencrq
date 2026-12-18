import type { SQL } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import type { RepositoryContext } from '../../registry';
import type { MisconfigurationCheck, MisconfigurationKind } from '../supporting-assets/constants';
import { isTlsPqcCheckKind, TESTED_MISCONFIGURATION_CHECK, UNRECOGNISED_LINE_KIND } from '../supporting-assets/constants';
import { misconfigurationDefinitionId } from './check-runs';

/** A misconfiguration by the check that reports it, its kind and the check's own words for it. */
export interface MisconfigurationKindRef {
  check: MisconfigurationCheck,
  kind: MisconfigurationKind,
  /** The check's own words for the defect (`misconfigurationDetail`), null for a kind that needs none. */
  detail: string | null,
}

/** A compliance check by its folded name, which its definition is filed under. */
export interface CheckNameRef {
  checkName: string,
}

/** What a page of one misconfiguration or one compliance check names it by. */
export type CheckRef = MisconfigurationKindRef | CheckNameRef;

export const isCheckNameRef = (ref: CheckRef): ref is CheckNameRef => 'checkName' in ref;

/** The blanks `finding_definition_identifier` trims, fewer than `String.prototype.trim` does. */
const DEFINITION_BLANKS = /^[\t\n\v\f\r ]*$/;

/**
 * Whether a reference can name a definition at all: `finding_definition_of` raises on a `tls-pqc`
 * kind that is no check and on a weakness with no wording, which a stored row never carries but a
 * request may.
 */
export const namesADefinition = (ref: CheckRef): boolean => {
  if (isCheckNameRef(ref)) {
    return !DEFINITION_BLANKS.test(ref.checkName);
  }
  return ref.check === TESTED_MISCONFIGURATION_CHECK
    ? isTlsPqcCheckKind(ref.kind) || ref.kind === UNRECOGNISED_LINE_KIND
    : ref.detail !== null && !DEFINITION_BLANKS.test(ref.detail);
};

/** The id of the definition a reference names, null while none was filed. Call `namesADefinition` first. */
export const definitionIdOfCheckRef = (views: RepositoryContext['views'], ref: CheckRef): SQL<string | null> => (isCheckNameRef(ref)
  ? sql<string | null>`(
    select ${views.findingDefinitions.id} from ${views.findingDefinitions}
    where ${views.findingDefinitions.kind} = 'compliance_check' and ${views.findingDefinitions.identifier} = ${ref.checkName}
  )`
  : misconfigurationDefinitionId(views, ref));
