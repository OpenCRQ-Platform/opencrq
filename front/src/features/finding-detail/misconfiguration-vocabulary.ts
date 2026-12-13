import { t } from '@lingui/core/macro';
import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { isTlsPqcCheckKind, TESTED_MISCONFIGURATION_CHECK, TLS_PQC_CHECK_NAMES } from '@app/module/client';
import type { FlawKind } from './dismissal-vocabulary';

/** Only a check that tests can pass: one that reports defects alone reads as a CVE does. */
export const misconfigurationFlawKind = (check: MisconfigurationCheck): FlawKind =>
  (check === TESTED_MISCONFIGURATION_CHECK ? 'technique' : 'cve');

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
    case 'unrecognised_line': return t`Unrecognised line`;
    default: return kind satisfies never;
  }
};

/** A finding's name without its port: a check's own identifier, else what the line reports. */
export const configurationCheckName = (kind: MisconfigurationKind): string =>
  (isTlsPqcCheckKind(kind) ? TLS_PQC_CHECK_NAMES[kind] : misconfigurationKindLabel(kind));

/** The type of every finding a configuration check writes, passed or failed. */
export const configurationCheckTypeLabel = (): string => t`Configuration check`;

export const misconfigurationCheckLabel = (check: MisconfigurationCheck): string => {
  switch (check) {
    case 'tls-pqc': return t`TLS and post-quantum readiness (tls-pqc)`;
    case 'openaev-weakness': return t`OpenAEV injector weakness (openaev-weakness)`;
    case 'xtm-one-weakness': return t`Scanner weakness through XTM One (xtm-one-weakness)`;
    default: return check satisfies never;
  }
};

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
