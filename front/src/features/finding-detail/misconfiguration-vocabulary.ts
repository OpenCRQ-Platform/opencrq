import { t } from '@lingui/core/macro';
import type { MisconfigurationCheck, MisconfigurationKind } from '@app/module/client';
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

/** What fixes a kind on every asset carrying it, with the setting to aim for when one names it. */
export const misconfigurationFix = (kind: MisconfigurationKind): { action: string, setting: string | null } => {
  switch (kind) {
    case 'handshake_failed': return { action: t`Make the endpoint complete a TLS handshake`, setting: null };
    case 'no_hybrid_key_exchange': return { action: t`Offer a hybrid key exchange group`, setting: 'X25519MLKEM768' };
    case 'legacy_protocol': return { action: t`Disable TLS 1.0 and TLS 1.1`, setting: null };
    case 'no_tls13': return { action: t`Enable TLS 1.3`, setting: null };
    case 'ca_on_p256': return { action: t`Move the chain to a certificate authority on a stronger key`, setting: 'P-384' };
    case 'key_below_transition_floor': return { action: t`Reissue the certificate on a key above the transition floor`, setting: 'RSA-3072' };
    case 'weak_certificate': return { action: t`Replace the weak certificate`, setting: null };
    case 'not_checked': return { action: t`Let the test reach the endpoint`, setting: null };
    case 'unrecognised_line': return { action: t`Fix what the line reports`, setting: null };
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

/** Said of a misconfiguration no enabled rule counts against a control, which the engine therefore never reads. */
export const noEngineEffectLabel = (): string => t`No effect on the engine`;

/** The lines a check reported that the connector does not recognise, which are the finding's only wording, on one line. */
export const unrecognisedLinesText = (lines: string): string => lines.replaceAll('\n', ' | ');
