import { t } from '@lingui/core/macro';
import type { FindingDefinitionKind, MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { isTlsPqcCheckKind, TLS_PQC_CHECK_NAMES } from '@app/module/client';
import type { CheckRef } from './check-ref';
import type { FlawKind } from './dismissal-vocabulary';
import { isCheckNameRef } from './check-ref';

export const misconfigurationKindLabel = (kind: MisconfigurationKind): string => {
  switch (kind) {
    case 'handshake_failed': return t`TLS handshake failed`;
    case 'no_hybrid_key_exchange': return t`No hybrid post-quantum key exchange`;
    case 'legacy_protocol': return t`Legacy TLS protocol accepted`;
    case 'no_tls13': return t`TLS 1.3 not supported`;
    case 'ca_on_p256': return t`Certificate authority on P-256`;
    case 'key_below_transition_floor': return t`Key below the transition floor`;
    case 'weak_certificate': return t`Weak certificate`;
    case 'not_checked': return t`Not checked`;
    case 'openaev_weakness': return t`Weakness reported by OpenAEV`;
    case 'xtm_one_weakness': return t`Weakness reported through XTM One`;
    case 'outside_weakness': return t`Weakness reported by an external connector`;
    case 'unrecognised_line': return t`Unrecognised line`;
    default: return kind satisfies never;
  }
};

/** A check's own identifier, else what the line reports. */
export const configurationCheckName = (kind: MisconfigurationKind): string =>
  (isTlsPqcCheckKind(kind) ? TLS_PQC_CHECK_NAMES[kind] : misconfigurationKindLabel(kind));

/** A weakness an external connector posted, which no test OpenCRQ or OpenAEV runs stands behind. */
export const isPostedWeakness = (check: MisconfigurationCheck): boolean => check === 'outside-weakness';

export const isPostedCheckRef = (ref: CheckRef): boolean => !isCheckNameRef(ref) && isPostedWeakness(ref.check);

export const configurationCheckLabel = (check?: MisconfigurationCheck): string =>
  (check !== undefined && isPostedWeakness(check) ? t`Reported weakness` : t`Configuration check`);

/** A check named by its name is a compliance check, any other reference a misconfiguration. */
export const checkRefFindingType = (ref: CheckRef): Extract<FindingDefinitionKind, 'misconfiguration' | 'compliance_check'> =>
  (isCheckNameRef(ref) ? 'compliance_check' : 'misconfiguration');

/** Only a check that tests can pass: one that reports defects alone reads as a CVE does. */
export const checkRefFlawKind = (ref: CheckRef): FlawKind => (isCheckNameRef(ref) ? 'technique' : 'cve');

/** A defect its kind alone does not name (an OpenAEV or XTM One weakness) is named by its detail, the injector's own words. */
export const misconfigurationLabel = (kind: MisconfigurationKind, detail: string | null = null): string =>
  detail ?? configurationCheckName(kind);

/**
 * What a finding row calls its check: a compliance check carries no kind and is named by its definition,
 * any other row by its wording, else by its kind.
 */
export const checkDisplayName = ({ checkTitle, kind, detail }: { checkTitle: string | null, kind: MisconfigurationKind | null, detail: string | null }): string =>
  checkTitle ?? (kind === null ? (detail ?? '') : misconfigurationLabel(kind, detail));

/** A defect named by its kind, or by its definition's name when it is a compliance check, which carries no kind. */
export const defectLabel = ({ kind, name }: { kind: MisconfigurationKind | null, name: string }): string =>
  (kind === null ? name : misconfigurationKindLabel(kind));

/** Said of a misconfiguration no enabled rule counts against a control, which the engine therefore never reads. */
export const noEngineEffectLabel = (): string => t`No effect on the engine`;

/** The lines a check reported that the connector does not recognise, which are the finding's only wording, on one line. */
export const unrecognisedLinesText = (lines: string): string => lines.replaceAll('\n', ' | ');
