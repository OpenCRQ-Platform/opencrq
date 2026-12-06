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
    case 'openaev_weakness': return t`Weakness reported by OpenAEV`;
    case 'xtm_one_weakness': return t`Weakness reported through XTM One`;
    default: return kind satisfies never;
  }
};

export const misconfigurationCheckLabel = (check: MisconfigurationCheck): string => {
  switch (check) {
    case 'tls-pqc': return t`TLS and post-quantum readiness (tls-pqc)`;
    case 'openaev-weakness': return t`OpenAEV injector weakness (openaev-weakness)`;
    case 'xtm-one-weakness': return t`Scanner weakness through XTM One (xtm-one-weakness)`;
    default: return check satisfies never;
  }
};

/**
 * The defect and where it was found, as one line: a port is part of what to fix. A defect its kind
 * alone does not name (an OpenAEV or XTM One weakness) is named by its detail, the injector's own words.
 */
export const misconfigurationLabel = (kind: MisconfigurationKind, port: number | null, detail: string | null = null): string => {
  const label = detail ?? misconfigurationKindLabel(kind);
  return port === null ? label : t`${label} (port ${port})`;
};
