import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { isTlsPqcCheckKind, TLS_PQC_CHECK_NAMES } from '@app/module/client';

/** A compliance check, named by its folded name: any source can report one. */
export interface CheckNameRef {
  checkName: string,
}

/** A misconfiguration, named by the check that reports it, its kind and its wording. */
export interface MisconfigurationKindRef {
  check: MisconfigurationCheck,
  kind: MisconfigurationKind,
  detail: string | null,
}

export type CheckRef = CheckNameRef | MisconfigurationKindRef;

export const isCheckNameRef = (ref: CheckRef): ref is CheckNameRef => 'checkName' in ref;

/** Lower-cased and with ASCII whitespace collapsed, as the backend files a check's name. */
export const foldCheckName = (name: string): string => name.replace(/[\t\n\v\f\r ]+/g, ' ').trim().toLowerCase();

/** The folded name of the OpenAEV `tls-pqc` check a kind stands for, null for a kind that is no check. */
export const tlsPqcFoldedCheckName = (kind: MisconfigurationKind): string | null =>
  (isTlsPqcCheckKind(kind) ? foldCheckName(TLS_PQC_CHECK_NAMES[kind]) : null);

interface CheckRefFields {
  checkName?: string | null,
  check?: MisconfigurationCheck | null,
  kind?: MisconfigurationKind | null,
  detail?: string | null,
}

/** A row's reference: its check name when it has one, else its check and kind, null when it names neither. */
export const checkRefOf = ({ checkName, check, kind, detail }: CheckRefFields): CheckRef | null => {
  if (checkName !== null && checkName !== undefined) {
    return { checkName };
  }
  if (check !== null && check !== undefined && kind !== null && kind !== undefined) {
    return { check, kind, detail: detail ?? null };
  }
  return null;
};

/** The fields a procedure takes to name the check or the misconfiguration. */
export const checkRefInput = (ref: CheckRef): { checkName: string } | { check: MisconfigurationCheck, kind: MisconfigurationKind, detail: string | null } =>
  (isCheckNameRef(ref) ? { checkName: ref.checkName } : { check: ref.check, kind: ref.kind, detail: ref.detail });

/** The reference of the check or misconfiguration an asset's finding reports, null on a CVE or technique finding. */
export const evidenceCheckRefOf = (finding: {
  checkName: string | null,
  misconfigurationCheck: MisconfigurationCheck | null,
  misconfigurationKind: MisconfigurationKind | null,
  misconfigurationDetail: string | null,
}): CheckRef | null =>
  checkRefOf({ checkName: finding.checkName, check: finding.misconfigurationCheck, kind: finding.misconfigurationKind, detail: finding.misconfigurationDetail });
