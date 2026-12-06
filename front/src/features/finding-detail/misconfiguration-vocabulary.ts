import { t } from '@lingui/core/macro';
import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
import type { FlawKind } from './dismissal-vocabulary';

/** A misconfiguration is reported only while present, as a CVE is: never "not exposed". */
export const MISCONFIGURATION_FLAW_KIND: FlawKind = 'cve';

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
    default: return kind satisfies never;
  }
};

export const misconfigurationCheckLabel = (check: MisconfigurationCheck): string => {
  switch (check) {
    case 'tls-pqc': return t`TLS and post-quantum readiness (tls-pqc)`;
    default: return check satisfies never;
  }
};

/** The defect and where it was found, as one line: a port is part of what to fix. */
export const misconfigurationLabel = (kind: MisconfigurationKind, port: number | null): string => {
  const label = misconfigurationKindLabel(kind);
  return port === null ? label : t`${label} (port ${port})`;
};
