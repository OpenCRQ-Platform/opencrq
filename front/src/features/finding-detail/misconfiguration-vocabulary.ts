import { t } from '@lingui/core/macro';
import type { FindingDefinitionKind, MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { isTlsPqcCheckKind, TESTED_MISCONFIGURATION_CHECK, TLS_PQC_CHECK_NAMES, UNRECOGNISED_LINE_KIND } from '@app/module/client';
import type { FlawKind } from './dismissal-vocabulary';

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

/** A finding's name without its port: a check's own identifier, else what the line reports. */
export const configurationCheckName = (kind: MisconfigurationKind): string =>
  (isTlsPqcCheckKind(kind) ? TLS_PQC_CHECK_NAMES[kind] : misconfigurationKindLabel(kind));

/** A weakness an external connector posted, which no test OpenCRQ or OpenAEV runs stands behind. */
export const isPostedWeakness = (check: MisconfigurationCheck): boolean => check === 'outside-weakness';

export const configurationCheckLabel = (check?: MisconfigurationCheck): string =>
  (check !== undefined && isPostedWeakness(check) ? t`Reported weakness` : t`Configuration check`);

/** As the backend files it: a `tls-pqc` check's own result is a compliance check, a line its connector does not recognise a misconfiguration. */
export const checkFindingType = (check: MisconfigurationCheck, kind: MisconfigurationKind): Extract<FindingDefinitionKind, 'misconfiguration' | 'compliance_check'> =>
  (check === TESTED_MISCONFIGURATION_CHECK && kind !== UNRECOGNISED_LINE_KIND ? 'compliance_check' : 'misconfiguration');

/** Only a check that tests can pass: one that reports defects alone, an unrecognised line among them, reads as a CVE does. */
export const misconfigurationFlawKind = (check: MisconfigurationCheck, kind: MisconfigurationKind): FlawKind =>
  (checkFindingType(check, kind) === 'compliance_check' ? 'technique' : 'cve');

/**
 * A finding's name with its port, which tells two findings of one check on one asset apart. A defect
 * its kind alone does not name (an OpenAEV or XTM One weakness) is named by its detail, the injector's own words.
 */
export const misconfigurationLabel = (kind: MisconfigurationKind, port: number | null, detail: string | null = null): string => {
  const label = detail ?? configurationCheckName(kind);
  return port === null ? label : t`${label} (port ${port})`;
};

/** The defect a failed check reports and where, as one line. */
export const misconfigurationDefectLabel = (kind: MisconfigurationKind, port: number | null): string => {
  const label = misconfigurationKindLabel(kind);
  return port === null ? label : t`${label} (port ${port})`;
};

/** Said of a misconfiguration no enabled rule counts against a control, which the engine therefore never reads. */
export const noEngineEffectLabel = (): string => t`No effect on the engine`;

/** The lines a check reported that the connector does not recognise, which are the finding's only wording, on one line. */
export const unrecognisedLinesText = (lines: string): string => lines.replaceAll('\n', ' | ');
