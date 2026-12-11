import { t } from '@lingui/core/macro';
import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import { isTlsPqcCheckKind, TLS_PQC_CHECK_NAMES } from '@app/module/client';
import type { FlawKind } from './dismissal-vocabulary';

/** A check reports what passed as much as what failed, as a technique's test does: a pass reads "not exposed". */
export const MISCONFIGURATION_FLAW_KIND: FlawKind = 'technique';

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
    default: return check satisfies never;
  }
};

/** A finding's name with its port, which tells two findings of one check on one asset apart. */
export const misconfigurationLabel = (kind: MisconfigurationKind, port: number | null): string => {
  const label = configurationCheckName(kind);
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
